import { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { checkIndexSource } from './index-source.js'
import { embedBatch, FORMAT, MODEL, queryInput } from './embedding.js'
import { lockIndexSession, lockSource, roles, write, type Tx } from './library-db.js'
import { idSchema } from './library.schemas.js'

const request = z.strictObject({
  documentId: idSchema,
  question: z.string(),
  topK: z.int().min(1).max(5).default(3),
})
// Provisional cut-off from controlled fixtures only. Recalibrate against approved live data.
export const MIN_SIMILARITY = 0.7
const CONTEXT_BYTES = 12_288

export interface RetrievedChunk {
  chunkId: string
  content: string
  similarity: number
  chunkIndex: number
  segmentIndex: number
  page: number | null
  startOffset: number
  endOffset: number
}

function bounded(rows: RetrievedChunk[]) {
  const chunks: RetrievedChunk[] = []
  for (const row of rows) {
    if (!Number.isFinite(row.similarity) || row.similarity < MIN_SIMILARITY) continue
    // Preserve whole quotes and their actual offsets. Include metadata and JSON escaping.
    if (Buffer.byteLength(JSON.stringify([...chunks, row])) > CONTEXT_BYTES) break
    chunks.push(row)
  }
  return chunks
}

type Snapshot = Awaited<ReturnType<typeof checkIndexSource>>['chunks']
type RetrievalChecks = {
  requestKey: string
  expected: Snapshot
  guard: (tx: Tx) => Promise<void>
  onMissing: () => AppError
}

async function ready(
  tx: Tx,
  actor: AuthIdentity,
  id: string,
  expected?: Snapshot,
  onMissing?: () => AppError,
) {
  await lockIndexSession(tx, actor)
  await lockSource(tx, actor.id, id, onMissing)
  const { chunks } = await checkIndexSource(tx, actor.id, id, { stage: 'retrieve', expected })
  await requireRole(tx, actor, roles)
  return chunks
}

// Internal only. Consumers must authorize their own operation and recheck sources on later use.
export function createRetrievalService(db: Database, ai: AiService) {
  return {
    async retrieve(
      identity: AuthIdentity,
      input: z.input<typeof request>,
      checks?: RetrievalChecks,
    ) {
      const actor = { ...identity }
      const { documentId, question, topK } = request.parse(input)
      const text = queryInput(question)
      const verify = async (tx: Tx, expected?: Snapshot) => {
        const chunks = await ready(tx, actor, documentId, expected, checks?.onMissing)
        await checks?.guard(tx)
        return chunks
      }
      const snapshot = await write(db, actor, (tx) => verify(tx, checks?.expected))
      const [vector] = await embedBatch(
        ai,
        actor,
        [text],
        async (tx) => {
          await verify(tx, snapshot)
        },
        checks?.requestKey,
      )
      return write(db, actor, async (tx) => {
        await verify(tx, snapshot)
        const rows = await tx.$queryRaw<RetrievedChunk[]>`
          SELECT c.id AS "chunkId", c.content, 1 - (c.embedding <=> ${vector}::vector) AS similarity,
            c.chunk_index AS "chunkIndex", c.segment_index AS "segmentIndex", c.page_start AS page,
            c.start_offset AS "startOffset", c.end_offset AS "endOffset"
          FROM document_chunks c JOIN documents d ON d.id = c.document_id
          WHERE d.owner_id = ${actor.id}::uuid AND d.id = ${documentId}::uuid AND d.status = 'READY'
            AND c.embedding IS NOT NULL AND c.embedding_model = ${MODEL}
            AND c.embedding_format_version = ${FORMAT}
          ORDER BY similarity DESC, c.chunk_index, c.id LIMIT ${topK}`
        const chunks = bounded(rows)
        await requireRole(tx, actor, roles)
        return { status: chunks.length ? ('context' as const) : ('no-context' as const), chunks }
      })
    },
  }
}
