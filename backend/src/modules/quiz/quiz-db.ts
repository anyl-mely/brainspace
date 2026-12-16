import { createHash } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { lockIndexSession, roles, write, type Tx } from '../library/library-db.js'

export function quizReceipt(parts: string[]) {
  const bytes = createHash('sha256').update(JSON.stringify(parts)).digest().subarray(0, 16)
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const s = bytes.toString('hex')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}

// Same lock order for editing, deleting and taking snapshots.
export async function lockQuiz(tx: Tx, ownerId: string, id: string) {
  const [row] = await tx.$queryRaw<
    { updatedAt: Date }[]
  >`SELECT updated_at AS "updatedAt" FROM quizzes WHERE owner_id=${ownerId}::uuid AND id=${id}::uuid FOR UPDATE`
  return row?.updatedAt
}

export function quizScope(db: Database) {
  return function scoped<T>(
    actor: AuthIdentity,
    run: (tx: Tx, ownerId: string) => Promise<T>,
    isolation?: 'RepeatableRead',
  ) {
    return write(
      db,
      actor,
      async (tx) => {
        await lockIndexSession(tx, actor)
        const result = await run(tx, actor.id)
        await requireRole(tx, actor, roles)
        return result
      },
      isolation,
    )
  }
}
