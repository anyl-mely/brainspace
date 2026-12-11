import { describe, expect, it } from 'vitest'
import {
  newChallenge,
  evaluateOtp,
  newGrant,
  grantDigest,
  otpDigest,
  OTP_TTL_MS,
  RESEND_MS,
  MAX_ATTEMPTS,
} from '../src/modules/account/otp.js'
const secret = 'isolated-test-secret-never-use-in-production'
const email = 'test@example.test'
const purpose = 'VERIFY_EMAIL' as const
const now = new Date('2026-12-07T00:00:00Z')
describe('Email OTP primitives', () => {
  it('generates six digits, binds hash to email, time and purpose', () => {
    const next = newChallenge(secret, purpose, email, null, now)
    if (next.skipReason) throw new Error('Expected OTP issuance')
    expect(next.code).toMatch(/^\d{6}$/)
    expect(next.data.otpHash).toMatch(/^[a-f0-9]{64}$/)
    expect(next.data.otpHash).not.toBe(next.code)
    expect(otpDigest(secret, 'RESET_PASSWORD', email, now, next.code)).not.toBe(next.data.otpHash)
    expect(otpDigest(secret, purpose, 'other@example.test', now, next.code)).not.toBe(
      next.data.otpHash,
    )
    expect(evaluateOtp(secret, purpose, email, next.data, next.code, now)).toBe('correct')
  })
  it('rejects expired, exhausted and already verified OTPs', () => {
    const next = newChallenge(secret, purpose, email, null, now)
    if (next.skipReason) throw new Error('Expected OTP issuance')
    expect(
      evaluateOtp(
        secret,
        purpose,
        email,
        next.data,
        next.code,
        new Date(now.getTime() + OTP_TTL_MS),
      ),
    ).toBe('unavailable')
    expect(
      evaluateOtp(
        secret,
        purpose,
        email,
        { ...next.data, failedAttempts: MAX_ATTEMPTS },
        next.code,
        now,
      ),
    ).toBe('unavailable')
    expect(
      evaluateOtp(secret, purpose, email, { ...next.data, verifiedAt: now }, next.code, now),
    ).toBe('unavailable')
    const wrong = next.code === '000000' ? '000001' : '000000'
    expect(evaluateOtp(secret, purpose, email, next.data, wrong, now)).toBe('wrong')
  })
  it('enforces resend cooldown and five requests in an hourly window', () => {
    const first = newChallenge(secret, purpose, email, null, now)
    if (first.skipReason) throw new Error('Expected OTP issuance')
    expect(
      newChallenge(secret, purpose, email, first.data, new Date(now.getTime() + RESEND_MS - 1)),
    ).toEqual({ skipReason: 'COOLDOWN' })
    const next = newChallenge(
      secret,
      purpose,
      email,
      first.data,
      new Date(now.getTime() + RESEND_MS),
    )
    if (next.skipReason) throw new Error('Expected OTP issuance')
    expect(next.code).not.toBe(first.code)
    expect(next.data.requestCount).toBe(2)
    expect(next.data.failedAttempts).toBe(0)
    expect(
      newChallenge(
        secret,
        purpose,
        email,
        { ...next.data, requestCount: 5 },
        new Date(now.getTime() + 2 * RESEND_MS),
      ),
    ).toEqual({ skipReason: 'QUOTA_EXHAUSTED' })
    expect(
      newChallenge(
        secret,
        purpose,
        email,
        { ...next.data, requestCount: 5 },
        new Date(now.getTime() + 60 * RESEND_MS),
      ).data?.requestCount,
    ).toBe(1)
  })
  it('issues an independent purpose-scoped high-entropy grant', () => {
    const next = newGrant(purpose, now)
    expect(next.grant).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(next.data.tokenHash).toBe(grantDigest(purpose, next.grant))
    expect(next.data.tokenHash).not.toBe(grantDigest('RESET_PASSWORD', next.grant))
    expect(next.data.expiresAt.getTime() - now.getTime()).toBe(600_000)
  })
})
