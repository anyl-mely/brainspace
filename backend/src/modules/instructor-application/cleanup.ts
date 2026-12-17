import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { day, objectKey, retention } from './schemas.js'

const take = 20
// No key is reused. Only a committed DELETING row (or a fenced tombstone)
// permits removal. The writer may have crashed before an in-flight put settled.
export async function purge(db: Database, storage: ObjectStorage, id: string, now: number) {
  const file = await db.instructorApplicationEvidence.findUnique({
    where: { id },
    select: { applicationId: true, objectKey: true, uncertain: true, status: true },
  })
  if (!file || !(file.status === 'DELETING' || (file.status === 'DELETED' && file.uncertain)))
    return
  if (file.objectKey !== objectKey(file.applicationId, id)) throw Error('Unmanaged evidence key')
  await storage.remove(file.objectKey)
  await db.instructorApplicationEvidence.updateMany({
    where: { id, status: file.status, uncertain: file.uncertain },
    data: {
      status: 'DELETED',
      sha256: null,
      cleanupAfter: file.uncertain ? new Date(now + day) : null,
    },
  })
}
export async function cleanEvidence(
  db: Database,
  storage: ObjectStorage,
  now = Date.now(),
  applicantId?: string,
) {
  const cutoff = new Date(now - retention),
    at = new Date(now)
  const owner = applicantId ? { applicantId } : {}
  const stale = { ...owner, status: 'DRAFT' as const, updatedAt: { lte: cutoff } }
  const drafts = await db.instructorApplication.findMany({
    where: stale,
    orderBy: { updatedAt: 'asc' },
    take,
    select: { id: true },
  })
  for (const { id } of drafts) {
    await db.instructorApplication.updateMany({
      where: { id, ...stale },
      data: { status: 'WITHDRAWN', withdrawnAt: at, version: { increment: 1 } },
    })
  }
  const due = { cleanupAfter: { lte: at } }
  const candidates = await db.instructorApplicationEvidence.findMany({
    where: {
      application: owner,
      OR: [
        due,
        {
          status: 'AVAILABLE',
          application: {
            ...owner,
            OR: [{ reviewedAt: { lte: cutoff } }, { withdrawnAt: { lte: cutoff } }],
          },
        },
      ],
    },
    orderBy: [{ cleanupAfter: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    take,
    select: { id: true, status: true },
  })
  for (const { id, status } of candidates) {
    try {
      if (status === 'AVAILABLE' || status === 'UPLOADING') {
        // Terminal timestamps never move. A competing finalize must lose this CAS.
        const changed = await db.instructorApplicationEvidence.updateMany({
          where: { id, status, ...(status === 'UPLOADING' ? due : {}) },
          data: { status: 'DELETING', uncertain: status === 'UPLOADING', cleanupAfter: at },
        })
        if (!changed.count) continue
      }
      await purge(db, storage, id, now)
    } catch {
      await db.instructorApplicationEvidence.updateMany({
        where: { id, status: { in: ['DELETING', 'DELETED'] } },
        data: { cleanupAfter: new Date(now + 300000) },
      })
      console.warn('evidence_cleanup_pending')
    }
  }
}
export function startEvidenceCleanup(db: Database, storage: ObjectStorage) {
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  let running: Promise<void>
  function tick() {
    running = cleanEvidence(db, storage)
      .catch(() => {
        console.warn('evidence_cleanup_unavailable')
      })
      .finally(() => {
        if (!stopped) timer = setTimeout(tick, 60000).unref()
      })
  }
  tick()
  return () => {
    stopped = true
    clearTimeout(timer)
    return running
  }
}
