import { isDeepStrictEqual } from 'node:util'
import { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import { limits } from '../ai/ai-config.js'
import { chunkDocument, MAX_CHUNKS } from './chunk-document.js'
import { MAX_TEXT, ProcessingError, type Segment } from './document-text.js'
import { documentInput, FORMAT, MODEL } from './embedding.js'
import type { Tx } from './library-db.js'

type Chunks = ReturnType<typeof chunkDocument>['chunks']
type Check =
  | { stage: 'claim'; title: string }
  | { stage: 'index'; expected: Chunks }
  | { stage: 'retrieve'; expected: Chunks | undefined }

// Each normalized page is trimmed. Its last chunk ends at the page length in UTF-16.
// Page text can itself contain double newlines. Overlapping chunks cannot be concatenated.
function matchesSource(id: string, mime: string, text: string, chunks: Chunks) {
  const pdf = mime === 'application/pdf'
  if ((!pdf && mime !== 'text/plain') || !text || text.length > MAX_TEXT) return false
  const segments: Segment[] = []
  let cursor = 0
  let i = 0
  let previousPage = 0
  while (i < chunks.length) {
    const first = chunks[i]!
    const page = first.pageStart
    if (first.segmentIndex !== segments.length) return false
    if (pdf) {
      if (page === null || page <= previousPage || page > 100) return false
      previousPage = page
    } else if (page !== null || i !== 0) return false

    if (i > 0) {
      if (!text.startsWith('\n\n', cursor)) return false
      cursor += 2
    }
    let length = 0
    while (i < chunks.length && chunks[i]!.segmentIndex === first.segmentIndex) {
      const chunk = chunks[i]!
      if (
        chunk.chunkIndex !== i ||
        chunk.pageStart !== page ||
        chunk.pageEnd !== page ||
        chunk.startOffset < 0 ||
        chunk.endOffset > text.length - cursor ||
        chunk.endOffset - chunk.startOffset !== chunk.content.length ||
        !text.startsWith(chunk.content, cursor + chunk.startOffset)
      )
        return false
      length = Math.max(length, chunk.endOffset)
      i++
    }
    const content = text.slice(cursor, cursor + length)
    if (!content || content.trim() !== content) return false
    segments.push({ page, text: content })
    cursor += length
  }
  if (cursor !== text.length) return false
  try {
    // Replay #24, including UUIDv8, chunk boundaries, overlap, order and cardinality.
    return isDeepStrictEqual(chunkDocument(id, segments).chunks, chunks)
  } catch (error) {
    if (error instanceof ProcessingError) return false
    throw error
  }
}

// Caller holds the owner-scoped document lock. Bound the data read from PostgreSQL
// even for corrupt rows. Never keep these locks across provider I/O.
export async function checkIndexSource(tx: Tx, ownerId: string, id: string, check: Check) {
  const ready = check.stage === 'retrieve'
  const invalid = () =>
    ready
      ? new AppError(409, 'INDEX_NOT_READY', 'A compatible ready index is required.')
      : new AppError(409, 'INDEX_SOURCE_INVALID', 'Document source is inconsistent.')
  const [source] = await tx.$queryRaw<{ mime: string; text: string }[]>`
    SELECT mime_type AS mime, extracted_text AS text FROM documents
    WHERE id=${id}::uuid AND owner_id=${ownerId}::uuid
      AND octet_length(extracted_text) BETWEEN 1 AND ${MAX_TEXT * 3}
      AND ${
        ready
          ? Prisma.sql`status='READY' AND processing_started_at IS NULL`
          : Prisma.sql`status='PROCESSING' AND processing_started_at IS NOT NULL`
      }`
  if (!source || source.text.length > MAX_TEXT) throw invalid()
  type Stored = Omit<Chunks[number], 'content'> & {
    content: string | null
    compatible: boolean | null
  }
  const rows = await tx.$queryRaw<Stored[]>`
    SELECT id, document_id AS "documentId", chunk_index AS "chunkIndex",
      segment_index AS "segmentIndex", page_start AS "pageStart", page_end AS "pageEnd",
      start_offset AS "startOffset", end_offset AS "endOffset",
      CASE WHEN octet_length(content) <= ${limits.embeddingBytes} THEN content END AS content,
      ${
        ready
          ? Prisma.sql`(embedding IS NOT NULL AND embedding_model = ${MODEL}
        AND embedding_format_version = ${FORMAT} AND (embedding <=> embedding) < 1)`
          : Prisma.sql`TRUE`
      } AS compatible
    FROM document_chunks WHERE document_id = ${id}::uuid
    ORDER BY chunk_index LIMIT ${MAX_CHUNKS + 1}
    ${ready ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR UPDATE`}`
  if (!rows.length || rows.length > MAX_CHUNKS) throw invalid()
  const chunks: Chunks = rows.map(({ compatible, content, ...fields }) => {
    if (!compatible || !content) throw invalid()
    return { ...fields, content }
  })
  // Classify corrupt stored chunks as a source conflict before validating provider input.
  if (
    !matchesSource(id, source.mime, source.text, chunks) ||
    (check.stage !== 'claim' && check.expected && !isDeepStrictEqual(check.expected, chunks))
  )
    throw invalid()
  const inputs =
    check.stage === 'claim' ? chunks.map((c) => documentInput(check.title, c.content)) : []
  return { chunks, inputs }
}
