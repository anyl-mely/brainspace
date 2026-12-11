import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { readEnv } from '../src/config/env.js'
import { createAccountMailSender } from '../src/modules/account/account-mail.js'

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }))
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail }) },
}))

const email = 'fixture-recipient@example.test'
const requestId = '00000000-0000-4000-8000-000000000001'
const purpose = 'VERIFY_EMAIL'
const code = '913427'
const secretText = email + ' ' + code + ' private-smtp-credential\r\nINJECTED_EVENT'

beforeEach(() => {
  vi.stubEnv('SMTP_HOST', '127.0.0.1')
  vi.stubEnv('SMTP_PORT', '1025')
  vi.stubEnv('SMTP_USER', '')
  vi.stubEnv('SMTP_PASS', '')
  vi.stubEnv('SMTP_FROM', 'test-sender@example.test')
  sendMail.mockReset()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function send() {
  return createAccountMailSender(readEnv({ NODE_ENV: 'test' }))(email, purpose, code, requestId)
}

describe('Account SMTP diagnostics with a mock transport', () => {
  it('correlates the attempt and relay acceptance while logging only reply codes and counts', async () => {
    sendMail.mockResolvedValue({
      accepted: [email],
      rejected: [],
      response: '250 2.0.0 ' + secretText,
    })
    await send()
    expect(console.info).toHaveBeenNthCalledWith(1, 'SMTP_SEND_ATTEMPT', {
      requestId,
      purpose,
      status: 'ATTEMPTED',
    })
    expect(console.info).toHaveBeenNthCalledWith(2, 'SMTP_SEND_RESULT', {
      requestId,
      purpose,
      status: 'ACCEPTED',
      accepted: 1,
      rejected: 0,
      responseCode: 250,
      durationMs: expect.any(Number),
    })
    expect(sendMail).toHaveBeenCalledTimes(1)
    expect(console.error).not.toHaveBeenCalled()
  })

  it.each([
    [{ code: 'EDNS' }, 'CONNECTION_FAILURE', 'NOT_ACCEPTED', null],
    [{ code: 'ESOCKET', originalCode: 'ECONNREFUSED' }, 'CONNECTION_FAILURE', 'NOT_ACCEPTED', null],
    [{ code: 'ECONNECTION', command: 'CONN' }, 'CONNECTION_FAILURE', 'UNKNOWN', null],
    [{ code: 'EAUTH', responseCode: 535 }, 'AUTHENTICATION_FAILURE', 'NOT_ACCEPTED', 535],
    [{ code: 'ETLS', command: 'STARTTLS', responseCode: 454 }, 'TLS_FAILURE', 'NOT_ACCEPTED', 454],
    [
      { code: 'ESOCKET', originalCode: 'ERR_TLS_CERT_ALTNAME_INVALID' },
      'TLS_FAILURE',
      'NOT_ACCEPTED',
      null,
    ],
    [
      { code: 'EENVELOPE', command: 'MAIL FROM', responseCode: 550 },
      'SENDER_OR_PROVIDER_REJECTION',
      'NOT_ACCEPTED',
      550,
    ],
    [
      { code: 'EMESSAGE', command: 'DATA', responseCode: 554 },
      'SENDER_OR_PROVIDER_REJECTION',
      'NOT_ACCEPTED',
      554,
    ],
    [
      { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550, rejected: [email] },
      'RECIPIENT_REJECTION',
      'NOT_ACCEPTED',
      550,
    ],
    [{ code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT' }, 'TIMEOUT', 'NOT_ACCEPTED', null],
    [
      { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT', command: 'CONN' },
      'TIMEOUT',
      'UNKNOWN',
      null,
    ],
  ])('classifies SMTP failure %#', async (error, category, relayOutcome, responseCode) => {
    sendMail.mockRejectedValue({ ...error, message: secretText, response: secretText })
    await expect(send()).rejects.toThrow('SMTP send failed.')
    expect(console.error).toHaveBeenCalledExactlyOnceWith('SMTP_SEND_FAILED', {
      requestId,
      purpose,
      status: 'FAILED',
      code: error.code,
      responseCode,
      accepted: category === 'RECIPIENT_REJECTION' ? 0 : null,
      rejected: 'rejected' in error ? 1 : null,
      category,
      relayOutcome,
      durationMs: expect.any(Number),
    })
    expect(sendMail).toHaveBeenCalledTimes(1)
  })

  it('drops unknown codes, SMTP text, addresses and secrets', async () => {
    sendMail.mockRejectedValue({
      code: secretText,
      responseCode: Infinity,
      response: '451-4.7.1 ' + secretText,
      message: secretText,
      rejected: [email],
    })
    await expect(send()).rejects.toThrow(/^SMTP send failed\.$/)
    expect(console.error).toHaveBeenCalledExactlyOnceWith('SMTP_SEND_FAILED', {
      requestId,
      purpose,
      status: 'FAILED',
      code: null,
      responseCode: 451,
      accepted: null,
      rejected: 1,
      category: 'UNEXPECTED_TRANSPORT_RESULT',
      relayOutcome: 'UNKNOWN',
      durationMs: expect.any(Number),
    })
    const logs = JSON.stringify(vi.mocked(console.error).mock.calls)
    for (const privateValue of [email, code, 'private-smtp-credential', 'INJECTED_EVENT'])
      expect(logs).not.toContain(privateValue)
  })

  it.each([
    [
      { accepted: [], rejected: [email], response: '550 ' + secretText },
      0,
      1,
      'RECIPIENT_REJECTION',
      'NOT_ACCEPTED',
    ],
    [
      { accepted: [email], rejected: [email], response: '250 ' + secretText },
      1,
      1,
      'UNEXPECTED_TRANSPORT_RESULT',
      'UNKNOWN',
    ],
    [undefined, null, null, 'UNEXPECTED_TRANSPORT_RESULT', 'UNKNOWN'],
  ])(
    'does not log acceptance for an unsuccessful or malformed result %#',
    async (result, accepted, rejected, category, relayOutcome) => {
      sendMail.mockResolvedValue(result)
      await expect(send()).rejects.toThrow('SMTP did not confirm recipient acceptance.')
      expect(console.info).toHaveBeenCalledTimes(1)
      expect(console.error).toHaveBeenCalledExactlyOnceWith('SMTP_SEND_FAILED', {
        requestId,
        purpose,
        status: 'FAILED',
        code: null,
        responseCode: result ? Number(result.response.slice(0, 3)) : null,
        accepted,
        rejected,
        category,
        relayOutcome,
        durationMs: expect.any(Number),
      })
    },
  )
})
