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

const summary = (ownerId: string) =>
  ({
    id: true,
    title: true,
    originalName: true,
    sizeBytes: true,
    mimeType: true,
    status: true,
    createdAt: true,
    updatedAt: true,
    tags: {
      where: { tag: { ownerId } },
      select: { tag: { select: tagSelect } },
      orderBy: { tagId: 'asc' },
    },
  }) as const
const detail = (ownerId: string) => ({ ...summary(ownerId), extractedText: true }) as const
function dto<T extends Prisma.DocumentGetPayload<{ select: ReturnType<typeof summary> }>>(row: T) {
  return { ...row, tags: row.tags.map((link) => link.tag) }
}
async function checkTags(tx: Tx, ownerId: string, ids: string[]) {
  if (ids.length && (await tx.tag.count({ where: { ownerId, id: { in: ids } } })) !== ids.length)
    throw missing()
}
const links = (ids: string[]) => ids.map((tagId) => ({ tagId }))
export function createLibraryService(db: Database, storage: ObjectStorage) {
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
        await lockSource(tx, ownerId, id)
        if (tagIds) await checkTags(tx, ownerId, tagIds)
        const row = await tx.document.update({
          where: { id, ownerId },
          data: {
            ...(title !== undefined && { title }),
            updatedAt: new Date(),
            ...(tagIds && { tags: { deleteMany: {}, create: links(tagIds) } }),
          },
          select: detail(ownerId),
        })
        return dto(row)
      })
    },
  }
}
