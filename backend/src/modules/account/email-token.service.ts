import { hash } from 'bcryptjs'
import { performance } from 'node:perf_hooks'
import type { Database } from '../../database/client.js'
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

const purpose = 'RESET_PASSWORD' as const
export function createEmailTokenService(db: Database, mail: AccountMailSender, secret: string) {
  return {
    async request(email: string, requestId: string | undefined) {
      const startedAt = performance.now()
      const issuance = await serial(db, async (tx) => {
        const user = await tx.user.findUnique({
          where: { email },
          select: { id: true, status: true, emailVerifiedAt: true },
        })
        if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt)
          return { skipReason: 'INELIGIBLE' } as const
        const where = { userId_purpose: { userId: user.id, purpose } }
        const previous = await tx.accountEmailToken.findUnique({ where })
        const next = newChallenge(secret, purpose, email, previous, new Date())
        if (next.skipReason) return next
        const data = { ...next.data, consumedAt: null }
        await tx.accountEmailToken.upsert({
          where,
          create: { userId: user.id, purpose, ...data },
          update: data,
        })
        return { code: next.code }
      })
      await deliverOtp(mail, email, purpose, requestId, startedAt, issuance)
    },
    async verify(email: string, code: string) {
      const grant = await serial(db, async (tx) => {
        const user = await tx.user.findUnique({
          where: { email },
          select: { id: true, status: true, emailVerifiedAt: true },
        })
        if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt) return null
        const where = { userId_purpose: { userId: user.id, purpose } }
        const row = await tx.accountEmailToken.findUnique({ where })
        if (!row || row.consumedAt) return null
        const now = new Date()
        const result = evaluateOtp(secret, purpose, email, row, code, now)
        if (result === 'unavailable') return null
        if (result === 'wrong') {
          await tx.accountEmailToken.update({ where, data: { failedAttempts: { increment: 1 } } })
          return null
        }
        const next = newGrant(purpose, now)
        await tx.accountEmailToken.update({ where, data: next.data })
        return next.grant
      })
      if (!grant) throw invalidOtp()
      return { grant }
    },
    async resetPassword(token: string, password: string) {
      const tokenHash = grantDigest(purpose, token)
      const candidate = await db.accountEmailToken.findFirst({
        where: {
          tokenHash,
          purpose,
          verifiedAt: { not: null },
          consumedAt: null,
          expiresAt: { gt: new Date() },
          user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
        },
      })
      if (!candidate) throw invalidGrant()
      const passwordHash = await hash(password, 12)
      await serial(db, async (tx) => {
        const now = new Date()
        const row = await tx.accountEmailToken.findFirst({
          where: {
            tokenHash,
            purpose,
            verifiedAt: { not: null },
            consumedAt: null,
            expiresAt: { gt: now },
            user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
          },
        })
        if (!row) throw invalidGrant()
        const claimed = await tx.accountEmailToken.updateMany({
          where: {
            id: row.id,
            tokenHash,
            consumedAt: null,
            verifiedAt: { not: null },
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        })
        if (claimed.count !== 1) throw invalidGrant()
        await tx.user.update({ where: { id: row.userId }, data: { passwordHash } })
        await tx.session.updateMany({
          where: { userId: row.userId, revokedAt: null },
          data: { revokedAt: now },
        })
      })
    },
  }
}
