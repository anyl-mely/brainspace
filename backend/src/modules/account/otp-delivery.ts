import { performance } from 'node:perf_hooks'
import type { AccountMailSender, EmailPurpose } from './account-mail.js'

type Issuance = { skipReason: 'INELIGIBLE' | 'COOLDOWN' | 'QUOTA_EXHAUSTED' } | { code: string }

export async function deliverOtp(
  mail: AccountMailSender,
  email: string,
  purpose: EmailPurpose,
  requestId: string | undefined,
  startedAt: number,
  issuance: Issuance,
) {
  if ('skipReason' in issuance) {
    console.info('OTP_SEND_SKIPPED', {
      requestId,
      purpose,
      status: 'SKIPPED',
      reason: issuance.skipReason,
      durationMs: Math.round(performance.now() - startedAt),
    })
    return
  }

  try {
    await mail(email, purpose, issuance.code, requestId)
  } catch {
    console.warn(
      purpose === 'VERIFY_EMAIL'
        ? 'REGISTRATION_EMAIL_DELIVERY_FAILED'
        : 'ACCOUNT_EMAIL_DELIVERY_FAILED',
      {
        requestId,
        purpose,
        status: 'FAILED',
        durationMs: Math.round(performance.now() - startedAt),
      },
    )
  }
}
