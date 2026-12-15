import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'

export type Tx = Prisma.TransactionClient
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
export async function write<T>(db: Database, actor: AuthIdentity, run: (tx: Tx) => Promise<T>) {
  try {
    return await db.$transaction(
      async (tx) => {
        await requireRole(tx, actor, roles)
        return run(tx)
      },
      { isolationLevel: 'ReadCommitted' },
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
export async function lockSource(tx: Tx, ownerId: string, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM documents WHERE id=${id}::uuid AND owner_id=${ownerId}::uuid AND status <> 'DELETING' FOR UPDATE`
  if (!rows.length) throw missing()
}
