import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import type { Database } from '../src/database/client.js'
import { createAccountRouter } from '../src/modules/account/account.routes.js'
import { MAX_REQUESTS, RESEND_MS, type OtpState } from '../src/modules/account/otp.js'

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }))
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail }) },
}))

const origin = 'http://localhost:5173'
const email = 'otp-delivery-fixture@example.test'
const now = new Date('2026-12-11T00:00:00Z')
const active = { id: 'fixture-user', role: 'STUDENT', status: 'ACTIVE', emailVerifiedAt: now }
const genericResponse = { success: true, data: { accepted: true } }

function fixture(user: typeof active | null) {
  let challenge: OtpState | null = null
  const store = {
    findUnique: vi.fn(() => challenge),
    upsert: vi.fn(({ update }: { update: OtpState }) => {
      challenge = update
    }),
  }
  const tx = {
    user: { findUnique: vi.fn(() => user) },
    registrationRequest: store,
    accountEmailToken: store,
  }
  const transaction = vi.fn(async (run: (db: typeof tx) => Promise<unknown>) => run(tx))
  const db = { $transaction: transaction } as unknown as Database
  const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
  const router = createAccountRouter(db, 'otp-delivery-fixture-secret', async () => null, config)
  const app = createApp(config, { accountRouter: router })
  return {
    post: (path: string) =>
      request(app)
        .post('/api/v1/auth/' + path)
        .set('Origin', origin)
        .send({ email }),
    challenge: () => challenge,
    writes: store.upsert,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.stubEnv('SMTP_HOST', '127.0.0.1')
  vi.stubEnv('SMTP_PORT', '1025')
  vi.stubEnv('SMTP_USER', '')
  vi.stubEnv('SMTP_PASS', '')
  vi.stubEnv('SMTP_FROM', 'test-sender@example.test')
  sendMail.mockReset().mockResolvedValue({ accepted: [email], rejected: [], response: '250 OK' })
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('Account OTP HTTP delivery outcomes', () => {
  it.each([
    ['register', 'VERIFY_EMAIL', active],
    ['forgot-password', 'RESET_PASSWORD', null],
    ['forgot-password', 'RESET_PASSWORD', { ...active, status: 'LOCKED' }],
  ])('keeps eligibility skips private for %s', async (path, purpose, user) => {
    const { post, writes } = fixture(user)
    const response = await post(path).set('X-Request-Id', 'untrusted-client-id')
    const requestId = response.get('X-Request-Id')
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/)
    expect(response.status).toBe(202)
    expect(response.body).toEqual(genericResponse)
    expect(writes).not.toHaveBeenCalled()
    expect(sendMail).not.toHaveBeenCalled()
    expect(console.info).toHaveBeenCalledExactlyOnceWith('OTP_SEND_SKIPPED', {
      requestId,
      purpose,
      status: 'SKIPPED',
      reason: 'INELIGIBLE',
      durationMs: expect.any(Number),
    })
  })

  it.each([
    ['register', 'resend-verification', 'VERIFY_EMAIL', null, 'REGISTRATION_EMAIL_DELIVERY_FAILED'],
    [
      'forgot-password',
      'forgot-password',
      'RESET_PASSWORD',
      active,
      'ACCOUNT_EMAIL_DELIVERY_FAILED',
    ],
  ])(
    'correlates %s with SMTP and preserves its challenge, cooldown and quota after failure',
    async (path, resend, purpose, user, failedEvent) => {
      const { post, challenge, writes } = fixture(user)
      sendMail.mockImplementationOnce(() => {
        // The transport runs after the challenge transaction has written its state.
        expect(challenge()).toMatchObject({
          issuedAt: now,
          otpHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          requestCount: 1,
        })
        return Promise.reject({ code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT', response: email })
      })
      const failed = await post(path)
      const first = challenge()
      expect(failed.status).toBe(202)
      expect(failed.body).toEqual(genericResponse)
      expect(sendMail).toHaveBeenCalledTimes(1)
      expect(first?.requestCount).toBe(1)
      expect(console.info).toHaveBeenCalledWith('SMTP_SEND_ATTEMPT', {
        requestId: failed.get('X-Request-Id'),
        purpose,
        status: 'ATTEMPTED',
      })
      expect(console.error).toHaveBeenCalledExactlyOnceWith(
        'SMTP_SEND_FAILED',
        expect.objectContaining({
          requestId: failed.get('X-Request-Id'),
          purpose,
          status: 'FAILED',
          category: 'TIMEOUT',
          relayOutcome: 'UNKNOWN',
        }),
      )
      expect(console.warn).toHaveBeenCalledExactlyOnceWith(failedEvent, {
        requestId: failed.get('X-Request-Id'),
        purpose,
        status: 'FAILED',
        durationMs: expect.any(Number),
      })

      const cooledDown = await post(resend)
      expect(cooledDown.status).toBe(202)
      expect(cooledDown.body).toEqual(genericResponse)
      expect(challenge()).toBe(first)
      expect(writes).toHaveBeenCalledTimes(1)
      expect(sendMail).toHaveBeenCalledTimes(1)
      expect(console.info).toHaveBeenCalledWith(
        'OTP_SEND_SKIPPED',
        expect.objectContaining({
          requestId: cooledDown.get('X-Request-Id'),
          purpose,
          reason: 'COOLDOWN',
        }),
      )

      for (let count = 2; count <= MAX_REQUESTS; count++) {
        vi.setSystemTime(now.getTime() + (count - 1) * RESEND_MS)
        const sent = await post(resend)
        expect(sent.status).toBe(202)
        expect(sent.body).toEqual(genericResponse)
        expect(challenge()?.requestCount).toBe(count)
        expect(console.info).toHaveBeenCalledWith(
          'SMTP_SEND_RESULT',
          expect.objectContaining({
            requestId: sent.get('X-Request-Id'),
            purpose,
            status: 'ACCEPTED',
          }),
        )
      }
      vi.setSystemTime(now.getTime() + MAX_REQUESTS * RESEND_MS)
      const exhausted = await post(resend)
      expect(exhausted.status).toBe(202)
      expect(exhausted.body).toEqual(genericResponse)
      expect(sendMail).toHaveBeenCalledTimes(MAX_REQUESTS)
      expect(writes).toHaveBeenCalledTimes(MAX_REQUESTS)
      expect(console.info).toHaveBeenCalledWith(
        'OTP_SEND_SKIPPED',
        expect.objectContaining({
          requestId: exhausted.get('X-Request-Id'),
          purpose,
          reason: 'QUOTA_EXHAUSTED',
        }),
      )
      for (const logger of [console.info, console.error, console.warn])
        expect(JSON.stringify(vi.mocked(logger).mock.calls)).not.toContain(email)
    },
  )

  it('keeps the shared IP request limit across registration, resend and recovery', async () => {
    const { post, writes } = fixture(active)
    for (const path of ['register', 'resend-verification', 'forgot-password']) {
      expect((await post(path)).status).toBe(202)
      expect((await post(path)).status).toBe(202)
    }
    const limited = await post('forgot-password')
    expect(limited.status).toBe(429)
    expect(limited.get('Retry-After')).toBe('60')
    expect(writes).toHaveBeenCalledTimes(1)
    expect(sendMail).toHaveBeenCalledTimes(1)
  })
})
