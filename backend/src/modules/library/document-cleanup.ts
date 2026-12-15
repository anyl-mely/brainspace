import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { write } from './library-db.js'

export const unavailable = () =>
  new AppError(503, 'STORAGE_UNAVAILABLE', 'Document storage unavailable.')
export function managedKey(ownerId: string, key: string) {
  if (
    !key.startsWith('documents/' + ownerId + '/') ||
    !/^documents\/[\da-f-]{36}\/[\da-f-]{36}$/.test(key)
  )
    throw unavailable()
  return key
}
type Pending = { id: string; ownerId: string; objectKey: string }
async function finish(db: Database, storage: ObjectStorage, { id, ownerId, objectKey }: Pending) {
  try {
    await storage.remove(managedKey(ownerId, objectKey))
    // Cascades chunks and document_tags. Nullable FK links are SET NULL atomically.
    await db.document.deleteMany({ where: { id, ownerId, objectKey, status: 'DELETING' } })
  } catch {
    throw new AppError(503, 'CLEANUP_PENDING', 'Access revoked. Cleanup will be retried.')
  }
}
const select = { id: true, ownerId: true, objectKey: true } as const
export async function deleteDocument(
  db: Database,
  storage: ObjectStorage,
  actor: AuthIdentity,
  id: string,
) {
  const record = await write(db, actor, async (tx) => {
    const doc = await tx.document.update({
      where: { id, ownerId: actor.id },
      data: { status: 'DELETING', extractedText: null },
      select,
    })
    // A conversation has one source. Also retire detached citations referring
    // to this document or its chunks. Never retain quotes or resolvable IDs.
    await tx.$executeRaw`
      UPDATE messages m SET citations_json = '[{"available":false}]'::jsonb
      FROM conversations c
      WHERE c.id = m.conversation_id AND c.owner_id = ${actor.id}::uuid
        AND m.citations_json IS NOT NULL AND m.citations_json NOT IN ('null'::jsonb, '[]'::jsonb)
        AND (c.document_id = ${id}::uuid
          OR m.citations_json::text ILIKE '%' || ${id} || '%'
          OR EXISTS (
            SELECT 1 FROM document_chunks ch WHERE ch.document_id = ${id}::uuid
              AND m.citations_json::text ILIKE '%' || ch.id::text || '%'
          ))
    `
    return doc
  })
  await finish(db, storage, record)
}

// Durable queue in documents. A failed batch must not starve newer deletes.
export async function retryCleanup(db: Database, storage: ObjectStorage, ownerId?: string) {
  const pending = await db.document.findMany({
    where: { status: 'DELETING', ...(ownerId && { ownerId }) },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: 20,
    select,
  })
  for (const doc of pending) {
    try {
      await finish(db, storage, doc)
    } catch {
      await db.document.updateMany({
        where: { id: doc.id, status: 'DELETING' },
        data: { updatedAt: new Date() },
      })
      console.warn('document_cleanup_pending')
    }
  }
}
export function startCleanup(db: Database, storage: ObjectStorage) {
  let timer: NodeJS.Timeout | undefined
  let stopped = false
  async function tick() {
    try {
      await retryCleanup(db, storage)
    } catch {
      console.warn('document_cleanup_unavailable')
    }
    if (!stopped) timer = setTimeout(tick, 60000).unref()
  }
  void tick()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
