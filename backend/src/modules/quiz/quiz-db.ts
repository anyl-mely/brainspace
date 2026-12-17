import type { Database } from '../../database/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { lockIndexSession, roles, write, type Tx } from '../library/library-db.js'

export { receiptUuid as quizReceipt } from '../../shared/receipt.js'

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
