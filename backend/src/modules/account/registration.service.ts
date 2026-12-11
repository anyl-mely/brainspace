import { hash } from 'bcryptjs'
import { performance } from 'node:perf_hooks'
import type { Database } from '../../database/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AccountMailSender } from './account-mail.js'
import { deliverOtp } from './otp-delivery.js'
import {
  evaluateOtp,
  grantDigest,
  invalidGrant,
  invalidOtp,
  newChallenge,
  newGrant,
  serial,
} from './otp.js'

const purpose = 'VERIFY_EMAIL' as const
const publicUser = {
  id: true,
  email: true,
  displayName: true,
  role: true,
  status: true,
  emailVerifiedAt: true,
} as const
// Only legacy unverified students may claim their previous account via email.
// Privileged legacy accounts require administrator-assisted recovery.
function eligible(user: { role: string; status: string; emailVerifiedAt: Date | null } | null) {
  return !user || (user.role === 'STUDENT' && user.status === 'ACTIVE' && !user.emailVerifiedAt)
}
export function createRegistrationService(db: Database, mail: AccountMailSender, secret: string) {
  return {
    async request(email: string, requestId: string | undefined) {
      const startedAt = performance.now()
      const issuance = await serial(db, async (tx) => {
        const existing = await tx.user.findUnique({
          where: { email },
          select: { role: true, status: true, emailVerifiedAt: true },
        })
        if (!eligible(existing)) return { skipReason: 'INELIGIBLE' } as const
        const previous = await tx.registrationRequest.findUnique({ where: { email } })
        const next = newChallenge(secret, purpose, email, previous, new Date())
        if (next.skipReason) return next
        await tx.registrationRequest.upsert({
          where: { email },
          create: { email, ...next.data },
          update: next.data,
        })
        return { code: next.code }
      })
      await deliverOtp(mail, email, purpose, requestId, startedAt, issuance)
    },
    async verify(email: string, code: string) {
      const grant = await serial(db, async (tx) => {
        const existing = await tx.user.findUnique({
          where: { email },
          select: { role: true, status: true, emailVerifiedAt: true },
        })
        if (!eligible(existing)) return null
        const row = await tx.registrationRequest.findUnique({ where: { email } })
        const now = new Date()
        const result = evaluateOtp(secret, purpose, email, row, code, now)
        if (result === 'unavailable') return null
        if (result === 'wrong') {
          await tx.registrationRequest.update({
            where: { email },
            data: { failedAttempts: { increment: 1 } },
          })
          return null // Commit the increment before throwing an error outside the transaction.
        }
        const next = newGrant(purpose, now)
        await tx.registrationRequest.update({ where: { email }, data: next.data })
        return next.grant
      })
      if (!grant) throw invalidOtp()
      return { grant }
    },
    async complete(input: { token: string; displayName: string; password: string }) {
      const tokenHash = grantDigest(purpose, input.token)
      const candidate = await db.registrationRequest.findUnique({ where: { tokenHash } })
      if (!candidate?.verifiedAt || candidate.expiresAt <= new Date()) throw invalidGrant()
      const passwordHash = await hash(input.password, 12)
      return serial(db, async (tx) => {
        const now = new Date()
        const pending = await tx.registrationRequest.findUnique({ where: { tokenHash } })
        if (!pending?.verifiedAt || pending.expiresAt <= now) throw invalidGrant()
        const existing = await tx.user.findUnique({
          where: { email: pending.email },
          select: { id: true, role: true, status: true, emailVerifiedAt: true },
        })
        if (!eligible(existing))
          throw new AppError(409, 'CONFLICT', 'Account already exists or is unavailable.')
        const claimed = await tx.registrationRequest.deleteMany({
          where: {
            email: pending.email,
            tokenHash,
            verifiedAt: { not: null },
            expiresAt: { gt: now },
          },
        })
        if (claimed.count !== 1) throw invalidGrant()
        if (existing) {
          const user = await tx.user.update({
            where: { id: existing.id },
            data: { passwordHash, displayName: input.displayName, emailVerifiedAt: now },
            select: publicUser,
          })
          await tx.session.updateMany({
            where: { userId: existing.id, revokedAt: null },
            data: { revokedAt: now },
          })
          await tx.accountEmailToken.updateMany({
            where: { userId: existing.id, consumedAt: null },
            data: { consumedAt: now },
          })
          return user
        }
        return tx.user.create({
          data: {
            email: pending.email,
            passwordHash,
            displayName: input.displayName,
            role: 'STUDENT',
            status: 'ACTIVE',
            emailVerifiedAt: now,
          },
          select: publicUser,
        })
      })
    },
  }
}
