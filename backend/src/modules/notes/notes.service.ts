import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { lockSource, missing, pageArgs, write } from '../library/library-db.js'
import type { CreateNote, NotesQuery, PatchNote } from './notes.schemas.js'

const summary = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
  document: { select: { id: true, title: true, status: true, ownerId: true } },
} as const
const detail = { ...summary, markdown: true } as const
type Summary = Prisma.NoteGetPayload<{ select: typeof summary }>

// Hide revoked sources immediately, even while storage cleanup and FK SET NULL are pending.
function dto(row: Summary, ownerId: string) {
  const doc = row.document
  const document =
    doc && doc.ownerId === ownerId && doc.status !== 'DELETING'
      ? { id: doc.id, title: doc.title }
      : null
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    documentId: document?.id ?? null,
    document,
  }
}

function full(row: Summary & { markdown: string }, ownerId: string) {
  return { ...dto(row, ownerId), markdown: row.markdown }
}

export function createNotesService(db: Database) {
  return {
    async list({ id: ownerId }: AuthIdentity, query: NotesQuery) {
      const where = { ownerId }
      const [rows, total] = await db.$transaction(
        [
          db.note.findMany({
            where,
            ...pageArgs(query),
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            select: summary,
          }),
          db.note.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return { items: rows.map((row) => dto(row, ownerId)), pagination: { ...query, total } }
    },
    async get({ id: ownerId }: AuthIdentity, id: string) {
      const row = await db.note.findFirst({ where: { id, ownerId }, select: detail })
      if (!row) throw missing()
      return full(row, ownerId)
    },
    create(actor: AuthIdentity, { title, markdown, documentId }: CreateNote) {
      const ownerId = actor.id
      return write(db, actor, async (tx) => {
        if (documentId) await lockSource(tx, ownerId, documentId)
        const row = await tx.note.create({
          data: { ownerId, title, markdown, documentId: documentId ?? null },
          select: detail,
        })
        return full(row, ownerId)
      })
    },
    update(actor: AuthIdentity, id: string, patch: PatchNote) {
      const ownerId = actor.id
      return write(db, actor, async (tx) => {
        if (patch.documentId) await lockSource(tx, ownerId, patch.documentId)
        const row = await tx.note.update({
          where: { id, ownerId },
          data: {
            ...(patch.title !== undefined && { title: patch.title }),
            ...(patch.markdown !== undefined && { markdown: patch.markdown }),
            ...(patch.documentId !== undefined && { documentId: patch.documentId }),
          },
          select: detail,
        })
        return full(row, ownerId)
      })
    },
    async remove(actor: AuthIdentity, id: string) {
      await write(db, actor, (tx) =>
        tx.note.delete({ where: { id, ownerId: actor.id }, select: { id: true } }),
      )
    },
  }
}
