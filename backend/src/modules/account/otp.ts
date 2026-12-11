import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { EmailPurpose } from './account-mail.js'

export const OTP_TTL_MS = 5 * 60_000
export const GRANT_TTL_MS = 10 * 60_000
export const RESEND_MS = 60_000
export const MAX_ATTEMPTS = 5
export const MAX_REQUESTS = 5
const HOUR_MS = 60 * 60_000
export type OtpState = {
  issuedAt: Date
  expiresAt: Date
  otpHash: string | null
  verifiedAt: Date | null
  failedAttempts: number
  requestWindowStart: Date | null
  requestCount: number
}
export const invalidOtp = () =>
  new AppError(
    400,
    'INVALID_OTP',
    'Invalid, expired or unavailable code. Request a new code if needed.',
  )
export const invalidGrant = () =>
  new AppError(
    400,
    'INVALID_EMAIL_TOKEN',
    'Verification expired or already used. Request a new code.',
  )
export function otpDigest(
  secret: string,
  purpose: EmailPurpose,
  email: string,
  issuedAt: Date,
  code: string,
) {
  const key = createHmac('sha256', secret).update('brainspace/email-otp-key/v3').digest()
  return createHmac('sha256', key)
    .update(JSON.stringify([purpose, email, issuedAt.toISOString(), code]))
    .digest('hex')
}
export function grantDigest(purpose: EmailPurpose, grant: string) {
  return createHash('sha256').update(`brainspace/email-grant/v3:${purpose}:${grant}`).digest('hex')
}
export function matchesDigest(left: string, right: string) {
  return (
    /^[a-f0-9]{64}$/.test(left) &&
    /^[a-f0-9]{64}$/.test(right) &&
    timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
  )
}
export function newChallenge(
  secret: string,
  purpose: EmailPurpose,
  email: string,
  previous: OtpState | null,
  now: Date,
) {
  if (previous && now.getTime() - previous.issuedAt.getTime() < RESEND_MS)
    return { skipReason: 'COOLDOWN' } as const
  const windowStart = previous?.requestWindowStart
  const sameWindow = windowStart != null && now.getTime() - windowStart.getTime() < HOUR_MS
  const count = sameWindow ? (previous?.requestCount ?? 0) : 0
  if (count >= MAX_REQUESTS) return { skipReason: 'QUOTA_EXHAUSTED' } as const
  let code: string
  do {
    code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  } while (
    previous?.otpHash &&
    matchesDigest(previous.otpHash, otpDigest(secret, purpose, email, previous.issuedAt, code))
  )
  return {
    code,
    data: {
      otpHash: otpDigest(secret, purpose, email, now, code),
      tokenHash: randomBytes(32).toString('hex'), // Unissued placeholder until OTP verification.
      issuedAt: now,
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      verifiedAt: null,
      failedAttempts: 0,
      requestWindowStart: sameWindow ? (windowStart ?? now) : now,
      requestCount: count + 1,
    },
  }
}
export function evaluateOtp(
  secret: string,
  purpose: EmailPurpose,
  email: string,
  row: OtpState | null,
  code: string,
  now: Date,
): 'unavailable' | 'wrong' | 'correct' {
  if (
    !row ||
    !row.otpHash ||
    row.verifiedAt ||
    row.expiresAt <= now ||
    row.failedAttempts >= MAX_ATTEMPTS
  )
    return 'unavailable'
  return matchesDigest(row.otpHash, otpDigest(secret, purpose, email, row.issuedAt, code))
    ? 'correct'
    : 'wrong'
}
export function newGrant(purpose: EmailPurpose, now: Date) {
  const grant = randomBytes(32).toString('base64url')
  return {
    grant,
    data: {
      tokenHash: grantDigest(purpose, grant),
      verifiedAt: now,
      expiresAt: new Date(now.getTime() + GRANT_TTL_MS),
    },
  }
}
export async function serial<T>(
  db: Database,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let i = 0; i < 3; i++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        !['P2034', 'P2002'].includes(String(error.code))
      )
        throw error
      if (i === 2) throw new AppError(409, 'CONFLICT', 'Concurrent update. Try again.')
    }
  }
  throw new AppError(409, 'CONFLICT', 'Concurrent update. Try again.')
}
