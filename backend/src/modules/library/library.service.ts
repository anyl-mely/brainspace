import { randomUUID } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import {
  lockSource,
  missing,
  newest,
  pageArgs,
  searchTitle,
  tagSelect,
  visible,
  write,
  type Tx,
} from './library-db.js'
import {
  normalizeName,
  type DocumentQuery,
  type TagQuery,
  type DocumentPatch,
} from './library.schemas.js'
import { unavailable } from './document-cleanup.js'
import type { Upload } from './upload.js'
import { AppError } from '../../shared/app-error.js'
import { publicFailure } from './document-text.js'
import { MAX_ATTEMPTS } from './document-worker.js'
import type { DocumentIndexer } from './document-indexer.js'

// A review timestamp must change even when two metadata writes share one millisecond.
const nextRevision = (previous: Date) => new Date(Math.max(Date.now(), previous.getTime() + 1))
const summary = (ownerId: string) =>
  ({
    id: true,
    title: true,
    originalName: true,
    sizeBytes: true,
    mimeType: true,
    status: true,
    processingAttempts: true,
    processingStartedAt: true,
    failureReason: true,
    _count: { select: { chunks: true } },
    createdAt: true,
    updatedAt: true,
    tags: {
      where: { tag: { ownerId } },
      select: { tag: { select: tagSelect } },
      orderBy: { tagId: 'asc' },
    },
  }) as const
const detail = (ownerId: string) => ({ ...summary(ownerId), extractedText: true }) as const
type Summary = Prisma.DocumentGetPayload<{ select: ReturnType<typeof summary> }>
function documentDto<T extends Summary>(row: T, indexer: Pick<DocumentIndexer, 'available'>) {
  const { failureReason, processingStartedAt, _count, ...fields } = row
  return {
    ...fields,
    indexing: row.status === 'PROCESSING' && _count.chunks > 0 && processingStartedAt !== null,
    indexingBusy:
      row.status === 'PROCESSING' && processingStartedAt === null && failureReason === 'INDEX_BUSY',
    indexingAvailable: indexer.available(row.createdAt),
    chunkCount: _count.chunks,
    failureCode: row.status === 'FAILED' ? publicFailure(failureReason) : null,
    canRetry: row.status === 'FAILED' && row.processingAttempts < MAX_ATTEMPTS,
    tags: row.tags.map((link) => link.tag),
  }
}
async function checkTags(tx: Tx, ownerId: string, ids: string[]) {
  if (ids.length && (await tx.tag.count({ where: { ownerId, id: { in: ids } } })) !== ids.length)
    throw missing()
}
const links = (ids: string[]) => ids.map((tagId) => ({ tagId }))
export function createLibraryService(
  db: Database,
  storage: ObjectStorage,
  indexer: Pick<DocumentIndexer, 'available'> = { available: () => false },
) {
  const dto = <T extends Summary>(row: T) => documentDto(row, indexer)
  return {
    async tags({ id: ownerId }: AuthIdentity, query: TagQuery) {
      const { page, limit, search } = query
      const where = {
        ownerId,
        normalizedName: searchTitle(search && normalizeName(search).toLowerCase()),
      }
      const [items, total] = await db.$transaction(
        [
          db.tag.findMany({ where, select: tagSelect, orderBy: [...newest], ...pageArgs(query) }),
          db.tag.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return { items, pagination: { page, limit, total } }
    },
    saveTag(actor: AuthIdentity, name: string, id?: string) {
      const data = { name, normalizedName: name.toLowerCase() }
      const ownerId = actor.id
      return write(db, actor, (tx) =>
        id
          ? tx.tag.update({ where: { id, ownerId }, data, select: tagSelect })
          : tx.tag.create({ data: { ...data, ownerId }, select: tagSelect }),
      )
    },
    deleteTag(actor: AuthIdentity, id: string) {
      return write(db, actor, (tx) =>
        tx.tag.delete({ where: { id, ownerId: actor.id }, select: { id: true } }),
      )
    },
    async list({ id: ownerId }: AuthIdentity, query: DocumentQuery) {
      const { page, limit, search, tagId, type, status } = query
      return db.$transaction(
        async (tx) => {
          if (tagId) await checkTags(tx, ownerId, [tagId])
          const where = {
            ownerId,
            title: searchTitle(search),
            status: status ?? visible.status,
            ...(type && { mimeType: type === 'pdf' ? 'application/pdf' : 'text/plain' }),
            ...(tagId && { tags: { some: { tagId } } }),
          }
          const rows = await tx.document.findMany({
            where,
            select: summary(ownerId),
            orderBy: [...newest],
            ...pageArgs(query),
          })
          return {
            items: rows.map(dto),
            pagination: { page, limit, total: await tx.document.count({ where }) },
          }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    async get(actor: AuthIdentity, id: string) {
      const row = await db.document.findFirst({
        where: { id, ownerId: actor.id, ...visible },
        select: detail(actor.id),
      })
      if (!row) throw missing()
      return dto(row)
    },
    retry(actor: AuthIdentity, id: string) {
      const ownerId = actor.id
      return write(db, actor, async (tx) => {
        const previous = await lockSource(tx, ownerId, id)
        const row = await tx.document.findUniqueOrThrow({
          where: { id, ownerId },
          select: {
            status: true,
            processingAttempts: true,
            extractedText: true,
            _count: { select: { chunks: true } },
          },
        })
        if (row.status !== 'FAILED')
          throw new AppError(409, 'DOCUMENT_NOT_FAILED', 'Only failed documents can be retried.')
        if (row.processingAttempts >= MAX_ATTEMPTS)
          throw new AppError(409, 'PROCESSING_LIMIT_REACHED', 'No attempts remaining.')
        // A complete extraction resumes at the #25 handoff. Otherwise the worker
        // consumes the next attempt when it claims the file.
        const resume = !!row.extractedText && row._count.chunks > 0
        if (!resume) await tx.documentChunk.deleteMany({ where: { documentId: id } })
        const next = await tx.document.update({
          where: { id, ownerId },
          data: {
            updatedAt: nextRevision(previous),
            processingStartedAt: null,
            failureReason: null,
            status: resume ? 'PROCESSING' : 'UPLOADED',
            ...(resume ? { processingAttempts: { increment: 1 } } : { extractedText: null }),
          },
          select: detail(ownerId),
        })
        return dto(next)
      })
    },
    async upload(
      actor: AuthIdentity,
      { bytes, mimeType, originalName, title, tagIds = [] }: Upload,
    ) {
      const ownerId = actor.id
      const objectKey = 'documents/' + ownerId + '/' + randomUUID()
      await storage.put(objectKey, bytes).catch(() => {
        throw unavailable()
      })
      let commitPossible = false
      try {
        return await write(db, actor, async (tx) => {
          await checkTags(tx, ownerId, tagIds)
          const row = await tx.document.create({
            data: {
              ownerId,
              title,
              objectKey,
              mimeType,
              originalName,
              sizeBytes: bytes.length,
              status: 'UPLOADED',
              tags: { create: links(tagIds) },
            },
            select: detail(ownerId),
          })
          const result = dto(row)
          commitPossible = true
          return result
        })
      } catch (error) {
        // Only an exception before the callback returns guarantees no COMMIT.
        if (!commitPossible)
          await storage
            .remove(objectKey)
            .catch(() => console.warn('document_reconciliation_pending'))
        else console.warn('document_reconciliation_pending')
        throw error
      }
    },
    update(actor: AuthIdentity, id: string, { title, tagIds }: DocumentPatch) {
      const ownerId = actor.id
      return write(db, actor, async (tx) => {
        const previous = await lockSource(tx, ownerId, id)
        if (tagIds) await checkTags(tx, ownerId, tagIds)
        const row = await tx.document.update({
          where: { id, ownerId },
          data: {
            ...(title !== undefined && { title }),
            updatedAt: nextRevision(previous),
            ...(tagIds && { tags: { deleteMany: {}, create: links(tagIds) } }),
          },
          select: detail(ownerId),
        })
        return dto(row)
      })
    },
  }
}
