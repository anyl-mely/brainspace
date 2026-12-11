import nodemailer from 'nodemailer'
import { performance } from 'node:perf_hooks'
import type { AppConfig } from '../../config/env.js'

export type EmailPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD'
export type AccountMailSender = (
  email: string,
  purpose: EmailPurpose,
  code: string,
  requestId: string | undefined,
) => Promise<void>

// Only fixed codes, numeric replies and counts may leave the SMTP transport in logs.
const smtpCodes = new Set([
  'EAUTH',
  'ECONNECTION',
  'EDNS',
  'EENVELOPE',
  'EMESSAGE',
  'EPROTOCOL',
  'EREQUIRETLS',
  'ESOCKET',
  'ESTREAM',
  'ETIMEDOUT',
  'ETLS',
])
const tlsSocketErrors = new Set([
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
])

function smtpFields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function recipientCount(value: unknown) {
  return Array.isArray(value) ? value.length : null
}

function replyCode({ responseCode, response }: Record<string, unknown>) {
  if (
    typeof responseCode === 'number' &&
    Number.isInteger(responseCode) &&
    responseCode >= 200 &&
    responseCode < 600
  )
    return responseCode
  const match = typeof response === 'string' && /^([2-5]\d{2})(?:[ -]|$)/.exec(response)
  return match ? Number(match[1]) : null
}

function failureDetails(error: unknown) {
  const fields = smtpFields(error)
  const { command, originalCode, timeoutType } = fields
  const code = typeof fields.code === 'string' && smtpCodes.has(fields.code) ? fields.code : null
  const responseCode = replyCode(fields)
  const rejected = recipientCount(fields.rejected)
  const details = { code, responseCode, accepted: null, rejected }
  const notAccepted = { ...details, relayOutcome: 'NOT_ACCEPTED' }
  const unknown = { ...details, relayOutcome: 'UNKNOWN' }

  if (code === 'ETIMEDOUT') {
    const setupTimedOut =
      timeoutType === 'CONNECT_TIMEOUT' ||
      timeoutType === 'GREETING_TIMEOUT' ||
      timeoutType === 'UPGRADE_TIMEOUT'
    return { ...(setupTimedOut ? notAccepted : unknown), category: 'TIMEOUT' }
  }
  if (code === 'EAUTH') return { ...notAccepted, category: 'AUTHENTICATION_FAILURE' }
  if (
    code === 'ETLS' ||
    code === 'EREQUIRETLS' ||
    (code === 'ESOCKET' && typeof originalCode === 'string' && tlsSocketErrors.has(originalCode))
  )
    return { ...notAccepted, category: 'TLS_FAILURE' }
  if (code === 'EENVELOPE' && command === 'RCPT TO')
    return { ...notAccepted, accepted: 0, category: 'RECIPIENT_REJECTION' }
  if (
    responseCode !== null &&
    responseCode >= 400 &&
    (command === 'MAIL FROM' ||
      command === 'DATA' ||
      command === 'EHLO' ||
      command === 'HELO' ||
      code === 'EPROTOCOL')
  )
    return { ...notAccepted, category: 'SENDER_OR_PROVIDER_REJECTION' }
  if (code === 'EDNS' || (code === 'ESOCKET' && originalCode === 'ECONNREFUSED'))
    return { ...notAccepted, category: 'CONNECTION_FAILURE' }
  // Nodemailer can use CONN for socket errors even after the message body was sent.
  if (code === 'ECONNECTION' || code === 'ESOCKET')
    return { ...unknown, category: 'CONNECTION_FAILURE' }
  return { ...unknown, category: 'UNEXPECTED_TRANSPORT_RESULT' }
}

export function createAccountMailSender(config: AppConfig): AccountMailSender {
  const production = config.nodeEnv === 'production'
  const host = process.env.SMTP_HOST || (production ? '' : '127.0.0.1')
  const port = Number(process.env.SMTP_PORT || (production ? 587 : 1025))
  const secure = process.env.SMTP_SECURE === 'true' || port === 465
  const user = process.env.SMTP_USER
  const pass = process.env.SMTP_PASS
  const from = process.env.SMTP_FROM || (production ? '' : 'BrainSpace <no-reply@example.test>')
  const local = ['127.0.0.1', 'localhost', '::1'].includes(host)
  if (
    !host ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    Boolean(user) !== Boolean(pass)
  )
    throw new Error('Invalid SMTP configuration.')
  if (production && (local || !user || !pass))
    throw new Error('Production requires authenticated SMTP.')
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure && !local,
    ...(user && pass ? { auth: { user, pass } } : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    logger: false,
    debug: false,
  })
  return async (email, purpose, code, requestId) => {
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid OTP.')
    const verify = purpose === 'VERIFY_EMAIL'
    const title = verify ? 'Xác thực địa chỉ email' : 'Đặt lại mật khẩu'
    const text = `${title}\n\nMã xác thực BrainSpace: ${code}\n\nNhập mã này trên BrainSpace. Mã có hiệu lực 5 phút và chỉ dùng một lần. Không chia sẻ mã. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.`
    const html = `<div style="background:#f4f6fa;padding:28px;font-family:Arial,sans-serif;color:#18233b"><div style="max-width:480px;margin:auto;background:#fff;border:1px solid #dce2ed;border-radius:14px;padding:28px"><h2 style="color:#4f39f6;margin-top:0">BrainSpace</h2><h3>${title}</h3><p>Nhập mã xác thực gồm 6 chữ số trên BrainSpace:</p><div style="background:#eef0ff;border-radius:8px;padding:20px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;color:#4f39f6">${code}</div><p>Mã có hiệu lực trong <strong>5 phút</strong> và chỉ được sử dụng một lần.</p><p>Không chia sẻ mã. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.</p><hr style="border:0;border-top:1px solid #dce2ed"><small>BrainSpace · Không gian học tập thông minh</small></div></div>`
    const startedAt = performance.now()
    const context = { requestId, purpose }
    const elapsed = () => Math.round(performance.now() - startedAt)
    console.info('SMTP_SEND_ATTEMPT', { ...context, status: 'ATTEMPTED' })

    let result: unknown
    let failure: ReturnType<typeof failureDetails> | undefined
    try {
      result = await transporter.sendMail({
        from,
        to: email,
        subject: verify ? 'Mã xác thực tài khoản BrainSpace' : 'Mã đặt lại mật khẩu BrainSpace',
        text,
        html,
        disableFileAccess: true,
        disableUrlAccess: true,
      })
    } catch (error) {
      failure = failureDetails(error)
    }
    if (failure) {
      console.error('SMTP_SEND_FAILED', {
        ...context,
        status: 'FAILED',
        ...failure,
        durationMs: elapsed(),
      })
      throw new Error('SMTP send failed.')
    }

    const fields = smtpFields(result)
    const accepted = recipientCount(fields.accepted)
    const rejected = recipientCount(fields.rejected)
    const responseCode = replyCode(fields)
    const summary = { ...context, accepted, rejected, responseCode, durationMs: elapsed() }
    if (accepted === 1 && rejected === 0 && (responseCode === null || responseCode < 300)) {
      console.info('SMTP_SEND_RESULT', { ...summary, status: 'ACCEPTED' })
      return
    }
    const recipientRejected = accepted === 0 && rejected === 1
    console.error('SMTP_SEND_FAILED', {
      ...summary,
      status: 'FAILED',
      code: null,
      category: recipientRejected ? 'RECIPIENT_REJECTION' : 'UNEXPECTED_TRANSPORT_RESULT',
      relayOutcome: recipientRejected ? 'NOT_ACCEPTED' : 'UNKNOWN',
    })
    throw new Error('SMTP did not confirm recipient acceptance.')
  }
}
