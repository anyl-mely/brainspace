import { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { AppError } from '../../shared/app-error.js'
import { quotaPolicy } from './ai-config.js'
import { AiError } from './ai-error.js'

const GENERATION = ['GENERATE_TEXT', 'GENERATE_STRUCTURED'] as const
const OPERATIONS = [...GENERATION, 'EMBED'] as const
export type AiOperation = (typeof OPERATIONS)[number]
// Internal, DB-only check of a consumer's source in the dispatch transaction.
export type DispatchGuard = (tx: Prisma.TransactionClient) => Promise<void>
const identitySchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  role: z.enum(['STUDENT', 'INSTRUCTOR', 'ADMIN']),
})

export interface AiUsage {
  reserve(identity: AuthIdentity, operation: AiOperation, requestKey: string): Promise<string>
  dispatch(identity: AuthIdentity, id: string, guard?: DispatchGuard): Promise<void>
  cancel(id: string): Promise<void>
  finish(id: string, status: 'SUCCESS' | 'FAILED', tokenCount: number | null): Promise<void>
}

type Tx = Prisma.TransactionClient

async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work()
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Error && 'code' in error && error.code === 'P2002')
      throw new AiError('DUPLICATE_REQUEST')
    throw new AiError('USAGE_UNAVAILABLE')
  }
}

function withUserLock<T>(
  db: Database,
  actor: AuthIdentity,
  work: (tx: Tx, userId: string, now: Date) => Promise<T>,
  guard?: DispatchGuard,
) {
  // A missing sessionId must never drop the session filter in Prisma.
  const verified = identitySchema.safeParse(actor)
  if (!verified.success) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
  const identity = verified.data
  return guarded(() =>
    db.$transaction(
      async (tx) => {
        // READ COMMITTED sees the previous worker's dispatch after acquiring this lock.
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${identity.id}::uuid FOR NO KEY UPDATE`
        // Recheck session and sample DB time after any wait for the source.
        await guard?.(tx)
        await requireRole(tx, identity, ['STUDENT', 'INSTRUCTOR'])
        // Transaction start may have been yesterday. Use one DB timestamp for the decision and write.
        const [clock] = await tx.$queryRaw<
          { now: Date }[]
        >`SELECT clock_timestamp()::timestamptz(3) AS now`
        if (!clock) throw new AiError('USAGE_UNAVAILABLE')
        return work(tx, identity.id, clock.now)
      },
      { isolationLevel: 'ReadCommitted' },
    ),
  )
}

async function checkQuota(tx: Tx, userId: string, now: Date) {
  const start = new Date(now)
  start.setUTCHours(0, 0, 0, 0)
  const used = await tx.aiUsageLog.count({
    where: {
      userId,
      operation: { in: [...GENERATION] },
      dispatchedAt: { gte: start, lt: new Date(start.getTime() + 86_400_000) },
    },
  })
  if (used >= quotaPolicy.dailyLimit) throw new AiError('QUOTA_EXCEEDED')
}

function pending(userId: string) {
  return { userId, operation: { in: [...OPERATIONS] }, status: 'PENDING' as const }
}

// One conditional write. PostgreSQL rechecks the predicate after any competing update.
// A late dispatch has its own expiry so a live transport cannot lose its slot.
async function recover(tx: Tx, userId: string, now: Date) {
  const cutoff = new Date(now.getTime() - quotaPolicy.expiryMs)
  const result = await tx.aiUsageLog.updateMany({
    where: {
      ...pending(userId),
      OR: [{ dispatchedAt: null, createdAt: { lte: cutoff } }, { dispatchedAt: { lte: cutoff } }],
    },
    data: { status: 'FAILED' },
  })
  return result.count
}

export function createAiUsage(db: Database) {
  const usage: AiUsage = {
    async reserve(actor, operation, requestKey) {
      return withUserLock(db, actor, async (tx, userId, now) => {
        const duplicate = await tx.aiUsageLog.findUnique({
          where: { userId_operation_requestKey: { userId, operation, requestKey } },
          select: { id: true },
        })
        if (duplicate) throw new AiError('DUPLICATE_REQUEST')
        if (operation !== 'EMBED') await checkQuota(tx, userId, now)
        await recover(tx, userId, now)
        const active = await tx.aiUsageLog.count({ where: pending(userId) })
        if (active >= quotaPolicy.concurrency) throw new AiError('CONCURRENCY_LIMIT')
        const row = await tx.aiUsageLog.create({
          data: { userId, operation, requestKey, createdAt: now, status: 'PENDING' },
          select: { id: true },
        })
        return row.id
      })
    },
    async dispatch(actor, id, guard) {
      await withUserLock(
        db,
        actor,
        async (tx, userId, now) => {
          const row = await tx.aiUsageLog.findFirst({
            where: { ...pending(userId), id, dispatchedAt: null },
            select: { operation: true, createdAt: true },
          })
          if (!row) throw new AiError('DUPLICATE_REQUEST')
          if (now.getTime() - row.createdAt.getTime() >= quotaPolicy.expiryMs)
            throw new AiError('RESERVATION_EXPIRED')
          if (row.operation !== 'EMBED') await checkQuota(tx, userId, now)
          const result = await tx.aiUsageLog.updateMany({
            where: { id, userId, status: 'PENDING', dispatchedAt: null },
            data: { dispatchedAt: now },
          })
          if (result.count !== 1) throw new AiError('DUPLICATE_REQUEST')
        },
        guard,
      )
    },
    async cancel(id) {
      // A failed or ambiguous dispatch must never cancel an already dispatched request.
      await guarded(() =>
        db.aiUsageLog.updateMany({
          where: { id, status: 'PENDING', dispatchedAt: null },
          data: { status: 'FAILED' },
        }),
      )
    },
    async finish(id, status, tokenCount) {
      const result = await guarded(() =>
        db.aiUsageLog.updateMany({
          where: { id, status: 'PENDING', dispatchedAt: { not: null } },
          data: { status, tokenCount },
        }),
      )
      if (result.count !== 1) throw new AiError('USAGE_UNAVAILABLE')
    },
  }
  return {
    ...usage,
    recoverExpired: (actor: AuthIdentity) => withUserLock(db, actor, recover),
  }
}
