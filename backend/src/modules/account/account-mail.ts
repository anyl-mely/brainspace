import nodemailer from 'nodemailer'
import type { AppConfig } from '../../config/env.js'

export type EmailPurpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD'
export type AccountMailSender = (
  email: string,
  purpose: EmailPurpose,
  code: string,
) => Promise<void>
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
  return async (email, purpose, code) => {
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid OTP.')
    const verify = purpose === 'VERIFY_EMAIL'
    const title = verify ? 'Xác thực địa chỉ email' : 'Đặt lại mật khẩu'
    const text = `${title}\n\nMã xác thực BrainSpace: ${code}\n\nNhập mã này trên BrainSpace. Mã có hiệu lực 5 phút và chỉ dùng một lần. Không chia sẻ mã. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.`
    const html = `<div style="background:#f4f6fa;padding:28px;font-family:Arial,sans-serif;color:#18233b"><div style="max-width:480px;margin:auto;background:#fff;border:1px solid #dce2ed;border-radius:14px;padding:28px"><h2 style="color:#4f39f6;margin-top:0">BrainSpace</h2><h3>${title}</h3><p>Nhập mã xác thực gồm 6 chữ số trên BrainSpace:</p><div style="background:#eef0ff;border-radius:8px;padding:20px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;color:#4f39f6">${code}</div><p>Mã có hiệu lực trong <strong>5 phút</strong> và chỉ được sử dụng một lần.</p><p>Không chia sẻ mã. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email.</p><hr style="border:0;border-top:1px solid #dce2ed"><small>BrainSpace · Không gian học tập thông minh</small></div></div>`
    console.info('SMTP_SEND_ATTEMPT', {
      purpose,
      host,
      port,
      secure,
      authenticated: Boolean(user && pass),
    })

    const result = await transporter
      .sendMail({
        from,
        to: email,
        subject: verify ? 'Mã xác thực tài khoản BrainSpace' : 'Mã đặt lại mật khẩu BrainSpace',
        text,
        html,
        disableFileAccess: true,
        disableUrlAccess: true,
      })
      .catch((error: unknown) => {
        console.error('SMTP_SEND_FAILED', {
          code:
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            typeof error.code === 'string'
              ? error.code
              : 'UNKNOWN',
          responseCode:
            typeof error === 'object' &&
            error !== null &&
            'responseCode' in error &&
            typeof error.responseCode === 'number'
              ? error.responseCode
              : null,
        })

        throw error
      })

    console.info('SMTP_SEND_RESULT', {
      purpose,
      accepted: result.accepted.length,
      rejected: result.rejected.length,
    })
    if (result.accepted.length !== 1 || result.rejected.length)
      throw new Error('SMTP did not accept recipient.')
  }
}
