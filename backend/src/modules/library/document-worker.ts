import { setTimeout as delay } from 'node:timers/promises'
import type { Database } from '../../database/client.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { managedKey } from './document-cleanup.js'
import { extractDocument, MAX_BYTES, ProcessingError, type FailureCode } from './document-text.js'
import { chunkDocument } from './chunk-document.js'

export const MAX_ATTEMPTS = 3
const LEASE_SECONDS = 60
// Covers one #26 reservation, dispatch timeout and short DB transactions.
export const INDEX_LEASE_SECONDS = 180

type Claim = {
  id: string
  ownerId: string
  objectKey: string
  sizeBytes: number
  mimeType: string
  attempt: number
  startedAt: Date
}

// Integration tests isolate by owner. A local acceptance run may exclude older uploads.
function partition(ownerId?: string, createdFrom?: Date) {
  const owner = ownerId === undefined ? Prisma.empty : Prisma.sql`AND owner_id = ${ownerId}::uuid`
  return createdFrom ? Prisma.sql`${owner} AND created_at >= ${createdFrom}` : owner
}

async function claim(db: Database, ownerId?: string, createdFrom?: Date) {
  const [job] = await db.$queryRaw<Claim[]>`
    WITH next AS (
      SELECT id FROM documents
      WHERE status = 'UPLOADED' AND processing_attempts < ${MAX_ATTEMPTS}
        AND extracted_text IS NULL ${partition(ownerId, createdFrom)}
      ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE documents d SET status = 'PROCESSING', processing_attempts = processing_attempts + 1,
      processing_started_at = clock_timestamp(), failure_reason = NULL, updated_at = clock_timestamp()
    FROM next WHERE d.id = next.id
    RETURNING d.id, owner_id AS "ownerId", object_key AS "objectKey", size_bytes AS "sizeBytes",
      mime_type AS "mimeType", processing_attempts AS attempt, processing_started_at AS "startedAt"
  `
  return job
}

// Waiting for indexing is a completed extraction, never a stale extraction lease.
export function recoverExtractions(db: Database, ownerId?: string, createdFrom?: Date) {
  return db.$executeRaw`
    WITH expired AS (
      SELECT id FROM documents WHERE status = 'PROCESSING' AND extracted_text IS NULL
        AND (processing_started_at IS NULL OR
          processing_started_at <= now() - make_interval(secs => ${LEASE_SECONDS}))
        ${partition(ownerId, createdFrom)}
      ORDER BY processing_started_at NULLS FIRST, id LIMIT 20 FOR UPDATE SKIP LOCKED
    )
    UPDATE documents d SET status = 'FAILED', failure_reason = 'PROCESSING_TIMEOUT',
      processing_started_at = NULL, updated_at = clock_timestamp()
    FROM expired WHERE d.id = expired.id
  `
}

// Only a user action can start an embedding job. Crashes never replay provider calls.
export function recoverIndexing(db: Database, ownerId?: string, createdFrom?: Date) {
  return db.$executeRaw`
    WITH expired AS (
      SELECT id FROM documents WHERE status = 'PROCESSING' AND extracted_text IS NOT NULL
        AND processing_started_at <= now() - make_interval(secs => ${INDEX_LEASE_SECONDS})
        ${partition(ownerId, createdFrom)}
      ORDER BY processing_started_at, id LIMIT 20 FOR UPDATE SKIP LOCKED
    )
    UPDATE documents d SET status = 'FAILED', failure_reason = 'EMBEDDING_FAILED',
      processing_started_at = NULL, updated_at = clock_timestamp()
    FROM expired WHERE d.id = expired.id
  `
}

async function finish(
  db: Database,
  job: Claim,
  result: ReturnType<typeof chunkDocument> | FailureCode,
) {
  return db.$transaction(async (tx) => {
    // Serialize with DELETE and retry. Check the database clock *after* acquiring the lock.
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM documents WHERE id = ${job.id}::uuid AND owner_id = ${job.ownerId}::uuid
        AND object_key = ${job.objectKey} AND status = 'PROCESSING' AND extracted_text IS NULL
        AND processing_attempts = ${job.attempt} AND processing_started_at = ${job.startedAt}
      FOR UPDATE
    `
    if (!rows.length) return
    const [lease] = await tx.$queryRaw<{ valid: boolean }[]>`
      SELECT ${job.startedAt}::timestamptz > clock_timestamp() - make_interval(secs => ${LEASE_SECONDS}) AS valid
    `
    if (!lease?.valid) return
    const where = { id: job.id }
    if (typeof result === 'string') {
      await tx.document.update({
        where,
        data: { status: 'FAILED', failureReason: result, processingStartedAt: null },
        select: { id: true },
      })
      return
    }
    await tx.documentChunk.deleteMany({ where: { documentId: job.id } })
    await tx.documentChunk.createMany({ data: result.chunks })
    await tx.document.update({
      where,
      data: { extractedText: result.extractedText, processingStartedAt: null, failureReason: null },
      select: { id: true },
    })
  })
}

async function readSource(storage: ObjectStorage, job: Claim) {
  const controller = new AbortController()
  try {
    const bytes = await Promise.race([
      storage.read(managedKey(job.ownerId, job.objectKey), MAX_BYTES, controller.signal),
      delay(10000, null, { signal: controller.signal }).then(() => {
        throw new ProcessingError('PROCESSING_TIMEOUT')
      }),
    ])
    if (!bytes || bytes.length !== job.sizeBytes) throw new ProcessingError('STORAGE_UNAVAILABLE')
    return bytes
  } catch (error) {
    throw error instanceof ProcessingError ? error : new ProcessingError('STORAGE_UNAVAILABLE')
  } finally {
    controller.abort()
  }
}

export async function processNextDocument(
  db: Database,
  storage: ObjectStorage,
  ownerId?: string,
  createdFrom?: Date,
) {
  const job = await claim(db, ownerId, createdFrom)
  if (!job) return false
  try {
    const bytes = await readSource(storage, job)
    const segments = await extractDocument(job.mimeType, bytes)
    await finish(db, job, chunkDocument(job.id, segments))
  } catch (error) {
    // A lost COMMIT acknowledgement cannot overwrite a completed extraction.
    await finish(db, job, error instanceof ProcessingError ? error.code : 'PROCESSING_FAILED')
  }
  return true
}

export function startDocumentWorker(
  db: Database,
  storage: ObjectStorage,
  ownerId?: string,
  createdFrom?: Date,
) {
  const stop = new AbortController()
  async function run() {
    while (!stop.signal.aborted) {
      try {
        await recoverExtractions(db, ownerId, createdFrom)
        await recoverIndexing(db, ownerId, createdFrom)
        if (stop.signal.aborted) break
        if (await processNextDocument(db, storage, ownerId, createdFrom)) continue
      } catch {
        console.warn('document_processing_unavailable')
      }
      await delay(3000, undefined, { signal: stop.signal, ref: false }).catch(() => undefined)
    }
  }
  const drained = run()
  return () => {
    stop.abort()
    return drained
  }
}
