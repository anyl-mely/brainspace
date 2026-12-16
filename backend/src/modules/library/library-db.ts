import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'

export type Tx = Prisma.TransactionClient
// Take the user lock before document locks, matching AI usage dispatch. Hold verified
// session and user rows stable through the short dispatch/commit/read transaction.
export async function lockIndexSession(tx: Tx, actor: AuthIdentity) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE u.id = ${actor.id}::uuid AND s.id = ${actor.sessionId}::uuid
      AND s.revoked_at IS NULL AND s.expires_at > clock_timestamp()
    FOR SHARE OF u,s`
  if (!rows.length) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
}
export const roles = ['STUDENT', 'INSTRUCTOR'] as const
export const missing = () => new AppError(404, 'NOT_FOUND', 'Resource not found.')
export const newest = [{ createdAt: 'desc' }, { id: 'desc' }] as const
export const visible = { status: { not: 'DELETING' } } as const
export const tagSelect = { id: true, name: true, createdAt: true, updatedAt: true } as const
export const searchTitle = (value?: string) =>
  value ? { contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : {}
export function pageArgs({ page, limit }: { page: number; limit: number }) {
  return { skip: (page - 1) * limit, take: limit }
}
export async function write<T>(
  db: Database,
  actor: AuthIdentity,
  run: (tx: Tx) => Promise<T>,
  isolationLevel: 'ReadCommitted' | 'RepeatableRead' = 'ReadCommitted',
) {
  try {
    return await db.$transaction(
      async (tx) => {
        await requireRole(tx, actor, roles)
        return run(tx)
      },
      { isolationLevel },
    )
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === 'P2025' || error.code === 'P2003') throw missing()
      if (error.code === 'P2002' || error.code === 'P2034')
        throw new AppError(409, 'CONFLICT', 'Duplicate name or concurrent change.')
    }
    throw error
  }
}
// Serialize link changes with the DELETING transition, even across API processes.
export async function lockSource(tx: Tx, ownerId: string, id: string, onMissing = missing) {
  const rows = await tx.$queryRaw<
    { updatedAt: Date }[]
  >`SELECT updated_at AS "updatedAt" FROM documents WHERE id=${id}::uuid AND owner_id=${ownerId}::uuid AND status <> 'DELETING' FOR UPDATE`
  if (!rows[0]) throw onMissing()
  return rows[0].updatedAt
}
