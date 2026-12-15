import type { Database } from '../../database/client.js'
import { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import { limits } from '../ai/ai-config.js'
import { AiError, type AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { checkIndexSource } from './index-source.js'
import { INDEX_LEASE_SECONDS, MAX_ATTEMPTS } from './document-worker.js'
import { compatible, embedBatch, FORMAT, MODEL } from './embedding.js'
import { lockIndexSession, lockSource, roles, write, type Tx } from './library-db.js'

const conflict = () =>
  new AppError(409, 'INDEX_NOT_AVAILABLE', 'Document is not awaiting indexing.')
const unavailable = () => new AppError(503, 'AI_UNAVAILABLE', 'Indexing unavailable.')

async function claim(
  db: Database,
  actor: AuthIdentity,
  id: string,
  ai: AiService | undefined,
  from: Date | undefined,
  expectedUpdatedAt: Date,
) {
  return write(db, actor, async (tx) => {
    await lockSource(tx, actor.id, id)
    if (!ai || !compatible(ai)) throw unavailable()
    const [row] = await tx.$queryRaw<
      {
        title: string
        objectKey: string
        attempt: number
        lease: Date
      }[]
    >`
      UPDATE documents SET processing_started_at = clock_timestamp(), failure_reason = NULL,
        updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
      WHERE id = ${id}::uuid AND owner_id = ${actor.id}::uuid AND status = 'PROCESSING'
        AND extracted_text IS NOT NULL AND processing_started_at IS NULL
        AND processing_attempts BETWEEN 1 AND ${MAX_ATTEMPTS}
        AND updated_at = ${expectedUpdatedAt}
        ${from ? Prisma.sql`AND created_at >= ${from}` : Prisma.empty}
      RETURNING title, object_key AS "objectKey", processing_attempts AS attempt, processing_started_at AS lease`
    if (!row) throw conflict()
    const { chunks, inputs } = await checkIndexSource(tx, actor.id, id, {
      stage: 'claim',
      title: row.title,
    })
    return { ai, job: { id, ownerId: actor.id, ...row, chunks, inputs } }
  })
}

type Claim = Awaited<ReturnType<typeof claim>>['job']

function fence(job: Claim) {
  return Prisma.sql`id = ${job.id}::uuid AND owner_id = ${job.ownerId}::uuid
    AND object_key = ${job.objectKey} AND status = 'PROCESSING' AND extracted_text IS NOT NULL
    AND processing_attempts = ${job.attempt} AND processing_started_at = ${job.lease}
    AND processing_started_at > clock_timestamp() - make_interval(secs => ${INDEX_LEASE_SECONDS})`
}

// Lock first so a wait behind DELETE, recovery or a metadata write cannot revive a stale lease.
async function renew(db: Database, actor: AuthIdentity, job: Claim) {
  return write(db, actor, async (tx) => {
    await lockSource(tx, actor.id, job.id)
    await requireRole(tx, actor, roles)
    const [row] = await tx.$queryRaw<{ lease: Date }[]>`
      UPDATE documents SET processing_started_at = clock_timestamp()
      WHERE ${fence(job)} RETURNING processing_started_at AS lease`
    if (!row) throw conflict()
    return row.lease
  })
}

async function checkClaim(tx: Tx, actor: AuthIdentity, job: Claim) {
  await lockIndexSession(tx, actor)
  await lockSource(tx, job.ownerId, job.id)
  const [valid] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM documents WHERE ${fence(job)}`
  if (!valid) throw conflict()
  await checkIndexSource(tx, job.ownerId, job.id, { stage: 'index', expected: job.chunks })
}

async function commit(db: Database, actor: AuthIdentity, job: Claim, vectors: string[]) {
  if (vectors.length !== job.chunks.length) throw conflict()
  await write(db, actor, async (tx) => {
    await checkClaim(tx, actor, job)
    const { chunks } = job
    const values = chunks.map(({ id }, i) => Prisma.sql`(${id}::uuid, ${vectors[i]}::vector)`)
    const saved = await tx.$executeRaw`
      UPDATE document_chunks c SET embedding = v.embedding, embedding_model = ${MODEL},
        embedding_format_version = ${FORMAT}, updated_at = clock_timestamp()
      FROM (VALUES ${Prisma.join(values)}) AS v(id, embedding)
      WHERE c.document_id = ${job.id}::uuid AND c.id = v.id`
    if (saved !== chunks.length) throw conflict()
    await requireRole(tx, actor, roles)
    const done = await tx.$executeRaw`
      UPDATE documents SET status = 'READY', processing_started_at = NULL,
        failure_reason = NULL, updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
      WHERE ${fence(job)}`
    if (done !== 1) throw conflict()
  })
}

async function run(
  db: Database,
  actor: AuthIdentity,
  job: Claim,
  ai: AiService,
  stop: AbortSignal,
) {
  // #26 calls the guard before authorizing transport. A timeout or rejected response
  // after that point is never proof that the provider received nothing.
  let beforeFirstDispatch = true
  try {
    const vectors: string[] = []
    for (let i = 0; i < job.inputs.length; i += limits.embeddingBatch) {
      job.lease = await renew(db, actor, job)
      stop.throwIfAborted()
      const inputs = job.inputs.slice(i, i + limits.embeddingBatch)
      vectors.push(
        ...(await embedBatch(ai, actor, inputs, async (tx) => {
          beforeFirstDispatch = false
          await checkClaim(tx, actor, job)
          stop.throwIfAborted()
        })),
      )
    }
    stop.throwIfAborted()
    await commit(db, actor, job, vectors)
  } catch (error) {
    const busy =
      beforeFirstDispatch && error instanceof AiError && error.reason === 'CONCURRENCY_LIMIT'
    // A revoked session can release only this exact claim. Check time after waiting for the row.
    await db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM documents WHERE ${fence(job)} FOR UPDATE`
      if (!locked.length) return
      await tx.$executeRaw`
        UPDATE documents SET
          ${busy ? Prisma.sql`failure_reason = 'INDEX_BUSY'` : Prisma.sql`status = 'FAILED', failure_reason = 'EMBEDDING_FAILED'`},
          processing_started_at = NULL,
          updated_at = GREATEST(clock_timestamp(), updated_at + interval '1 millisecond')
        WHERE ${fence(job)}`
    })
  }
}

// No backlog. A slot covers admission as well as sequential processing and finalization.
export function createDocumentIndexer(db: Database, ai?: AiService, from?: Date) {
  const stop = new AbortController()
  const active = new Set<Promise<void>>()
  const enabled = !!ai && compatible(ai)
  return {
    available(createdAt: Date) {
      return enabled && !stop.signal.aborted && (!from || createdAt >= from)
    },
    async start(identity: AuthIdentity, id: string, expectedUpdatedAt: Date) {
      if (stop.signal.aborted) throw unavailable()
      if (active.size >= 2) throw new AppError(429, 'RATE_LIMITED', 'Indexing slots busy.')
      const { id: userId, role, sessionId } = identity
      const actor = { id: userId, role, sessionId }
      const admitted = claim(db, actor, id, ai, from, expectedUpdatedAt)
      const task = admitted
        .then(
          ({ job, ai }) => run(db, actor, job, ai, stop.signal),
          () => undefined,
        )
        .catch(() => console.warn('document_index_recovery_pending'))
        .finally(() => active.delete(task))
      active.add(task)
      await admitted
      return { id, status: 'PROCESSING' as const }
    },
    async drain() {
      await Promise.all(active)
    },
    async stop() {
      stop.abort()
      await Promise.all(active)
    },
  }
}

export type DocumentIndexer = ReturnType<typeof createDocumentIndexer>
