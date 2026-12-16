import { createHash } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import { AiError, type AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { compatible, queryInput } from '../library/embedding.js'
import { checkIndexSource } from '../library/index-source.js'
import {
  lockIndexSession,
  lockSource,
  missing,
  newest,
  pageArgs,
  roles,
  searchTitle,
  write,
  type Tx,
} from '../library/library-db.js'
import { createRetrievalService } from '../library/retrieval.service.js'
import { answer, storedCitations } from './answer.js'
import type { Ask, ConversationQuery, Create, HistoryQuery } from './tutor.schemas.js'

const summary = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
  document: { select: { id: true, ownerId: true, status: true, title: true, createdAt: true } },
} as const
const fields = { id: true, createdAt: true, body: true, sender: true, citationsJson: true } as const
type Conversation = Prisma.ConversationGetPayload<{ select: typeof summary }>
type Message = Prisma.MessageGetPayload<{ select: typeof fields }>
type Snapshot = Awaited<ReturnType<typeof checkIndexSource>>['chunks']
const lost = () => new AppError(409, 'SOURCE_UNAVAILABLE', 'Conversation source unavailable.')
const disabled = () => new AppError(503, 'AI_UNAVAILABLE', 'Tutor unavailable.')
const explanation = 'Giải thích đoạn này trong tài liệu'
const suggestion = (content: string) => explanation + ': “' + content + '”'

// UUIDv8 receipt, scoped to the conversation. A reader with a lost HTTP response
// can identify their own turn without putting the request key in a URL or log.
function receipt(id: string, key: string) {
  const bytes = createHash('sha256')
    .update(id + ':' + key)
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = bytes.toString('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}

function providerError(error: unknown): never {
  if (error instanceof AiError && error.reason === 'AI_CONFIGURATION_ERROR') throw disabled()
  throw error
}

function dto({ document, ...row }: Conversation, ownerId: string) {
  return {
    ...row,
    document:
      document?.ownerId === ownerId && document.status === 'READY'
        ? { id: document.id, title: document.title }
        : null,
  }
}

function message({ citationsJson, ...row }: Message, chunks: Snapshot) {
  const empty = { ...row, citations: [] }
  if (row.sender === 'USER') {
    const ref =
      citationsJson && typeof citationsJson === 'object' && !Array.isArray(citationsJson)
        ? citationsJson.excerpt
        : null
    const chunk = ref && row.body === explanation ? chunks.find((c) => c.id === ref) : null
    return { ...empty, body: chunk ? suggestion(chunk.content) : row.body, status: null }
  }
  if (Array.isArray(citationsJson) && !citationsJson.length)
    return { ...empty, status: 'insufficient' }
  const parsed = storedCitations.safeParse(citationsJson)
  if (
    !parsed.success ||
    !parsed.data.every((c) =>
      chunks.some(
        (chunk) =>
          chunk.id === c.chunkId &&
          chunk.documentId === c.documentId &&
          chunk.pageStart === c.page &&
          chunk.content.includes(c.quote),
      ),
    )
  )
    return { ...empty, status: 'unavailable' }
  return { ...row, status: 'answered', citations: parsed.data }
}

// Same lock order as usage and Library. Read the FK optimistically, then check it
// again under the conversation lock after the source is stable (including SET NULL).
async function locked(tx: Tx, actor: AuthIdentity, id: string) {
  await tx.$queryRaw`SELECT id FROM conversations WHERE id=${id}::uuid AND owner_id=${actor.id}::uuid FOR UPDATE`
  const row = await tx.conversation.findFirst({ where: { id, ownerId: actor.id }, select: summary })
  if (!row) throw missing()
  return row
}

async function inspect(tx: Tx, actor: AuthIdentity, id: string) {
  await lockIndexSession(tx, actor)
  const ref = await tx.conversation.findFirst({
    where: { id, ownerId: actor.id },
    select: { documentId: true },
  })
  if (!ref) throw missing()
  let chunks: Snapshot = []
  const documentId = ref.documentId
  if (documentId) {
    try {
      await lockSource(tx, actor.id, documentId, lost)
      chunks = (
        await checkIndexSource(tx, actor.id, documentId, { stage: 'retrieve', expected: undefined })
      ).chunks
    } catch (error) {
      if (!(error instanceof AppError) || error.status !== 409) throw error
      // History survives an unavailable or inconsistent source.
    }
  }
  const row = await locked(tx, actor, id)
  if (
    row.document?.id !== documentId ||
    row.document?.ownerId !== actor.id ||
    row.document.status !== 'READY'
  )
    chunks = []
  await requireRole(tx, actor, roles)
  return { row, chunks }
}

export function createTutorService(db: Database, ai?: AiService, from?: Date) {
  const enabled = (doc: Conversation['document']) =>
    !!(doc && ai && compatible(ai) && (!from || doc.createdAt >= from))
  function detail(row: Conversation, ownerId: string, available: boolean) {
    const item = dto(row, ownerId)
    return {
      ...item,
      document: available ? item.document : null,
      canSend: available && enabled(row.document),
    }
  }
  return {
    list(actor: AuthIdentity, { page, limit, search }: ConversationQuery) {
      return write(db, actor, async (tx) => {
        await lockIndexSession(tx, actor)
        const where = { ownerId: actor.id, title: searchTitle(search) }
        const rows = await tx.conversation.findMany({
          where,
          select: summary,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          ...pageArgs({ page, limit }),
        })
        const total = await tx.conversation.count({ where })
        await requireRole(tx, actor, roles)
        return { items: rows.map((row) => dto(row, actor.id)), pagination: { page, limit, total } }
      })
    },
    create(actor: AuthIdentity, { documentId, title }: Create) {
      return write(db, actor, async (tx) => {
        await lockIndexSession(tx, actor)
        const source = await tx.document.findFirst({
          where: { id: documentId, ownerId: actor.id },
          select: { id: true },
        })
        if (!source) throw missing()
        await lockSource(tx, actor.id, documentId, lost)
        await checkIndexSource(tx, actor.id, documentId, { stage: 'retrieve', expected: undefined })
        await requireRole(tx, actor, roles)
        const row = await tx.conversation.create({
          data: { ownerId: actor.id, documentId, title },
          select: summary,
        })
        return detail(row, actor.id, true)
      })
    },
    get(actor: AuthIdentity, id: string) {
      return write(db, actor, async (tx) => {
        const { row, chunks } = await inspect(tx, actor, id)
        return detail(row, actor.id, !!chunks.length)
      })
    },
    rename(actor: AuthIdentity, id: string, title: string) {
      return write(db, actor, async (tx) => {
        const { chunks } = await inspect(tx, actor, id)
        const row = await tx.conversation.update({
          where: { id, ownerId: actor.id },
          data: { title },
          select: summary,
        })
        return detail(row, actor.id, !!chunks.length)
      })
    },
    remove(actor: AuthIdentity, id: string) {
      return write(db, actor, async (tx) => {
        await lockIndexSession(tx, actor)
        await requireRole(tx, actor, roles)
        await tx.conversation.delete({ where: { id, ownerId: actor.id }, select: { id: true } })
      })
    },
    messages(actor: AuthIdentity, id: string, { page, limit, before }: HistoryQuery) {
      return write(db, actor, async (tx) => {
        const { chunks } = await inspect(tx, actor, id)
        const where = { conversationId: id }
        if (
          before &&
          !(await tx.message.findFirst({ where: { ...where, id: before }, select: { id: true } }))
        )
          throw missing()
        const rows = await tx.message.findMany({
          where,
          select: fields,
          orderBy: [...newest],
          ...pageArgs({ page, limit }),
          ...(before && { cursor: { id: before }, skip: 1 }),
          take: limit + 1,
        })
        const total = await tx.message.count({ where })
        const more = rows.length > limit
        const items = rows
          .slice(0, limit)
          .reverse()
          .map((row) => message(row, chunks))
        return {
          items,
          pagination: { page, limit, total },
          nextBefore: more ? items[0]?.id : null,
          sourceAvailable: !!chunks.length,
        }
      })
    },
    open(actor: AuthIdentity, id: string, messageId: string, position: number) {
      return write(db, actor, async (tx) => {
        const { chunks } = await inspect(tx, actor, id)
        if (!chunks.length) throw lost()
        const row = await tx.message.findFirst({
          where: { id: messageId, conversationId: id, sender: 'ASSISTANT' },
          select: fields,
        })
        if (!row) throw missing()
        const citation = message(row, chunks).citations[position - 1]
        const chunk = chunks.find((c) => c.id === citation?.chunkId)
        if (!chunk || !citation) throw missing()
        return { ...citation, content: chunk.content, suggestedQuestion: suggestion(chunk.content) }
      })
    },
    async send(actor: AuthIdentity, id: string, { question, requestKey }: Ask) {
      queryInput(question)
      const { row, chunks: expected } = await write(db, actor, (tx) => inspect(tx, actor, id))
      if (!row.document || row.document.ownerId !== actor.id || row.document.status === 'DELETING')
        throw lost()
      if (!expected.length)
        throw new AppError(409, 'INDEX_NOT_READY', 'A compatible ready index is required.')
      if (!ai || !enabled(row.document)) throw disabled()
      const documentId = row.document.id
      async function checkConversation(tx: Tx) {
        const current = await locked(tx, actor, id)
        if (
          current.document?.id !== documentId ||
          current.document.ownerId !== actor.id ||
          current.document.status !== 'READY'
        )
          throw lost()
        if (!enabled(current.document)) throw disabled()
        await requireRole(tx, actor, roles)
      }
      async function guard(tx: Tx) {
        await lockIndexSession(tx, actor)
        await lockSource(tx, actor.id, documentId, lost)
        await checkIndexSource(tx, actor.id, documentId, { stage: 'retrieve', expected })
        await checkConversation(tx)
      }
      const result = await createRetrievalService(db, ai)
        .retrieve(
          actor,
          { documentId, question, topK: 3 },
          { requestKey, expected, guard: checkConversation, onMissing: lost },
        )
        .catch(providerError)
      const reply = await answer(
        ai,
        actor,
        requestKey,
        question,
        documentId,
        result.chunks,
        guard,
      ).catch(providerError)
      // The exact server suggestion is reconstructible from the approved source.
      // Retire the pointer with other citations instead of persisting a second copy.
      const excerpt = expected.find((c) => suggestion(c.content) === question)
      return write(db, actor, async (tx) => {
        await guard(tx)
        // Serialize commits, not network calls. Timestamptz(3) must remain strictly
        // increasing within this conversation even on clock rollback / same-ms writes.
        const last = await tx.message.findFirst({
          where: { conversationId: id },
          orderBy: [...newest],
          select: { createdAt: true },
        })
        const start = Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1)
        const end = new Date(start + 1)
        const user = await tx.message.create({
          data: {
            id: receipt(id, requestKey),
            conversationId: id,
            sender: 'USER',
            body: excerpt ? explanation : question,
            ...(excerpt && { citationsJson: { excerpt: excerpt.id } }),
            createdAt: new Date(start),
          },
          select: fields,
        })
        const assistant = await tx.message.create({
          data: { conversationId: id, sender: 'ASSISTANT', ...reply, createdAt: end },
          select: fields,
        })
        await tx.conversation.update({
          where: { id, ownerId: actor.id, documentId },
          data: { updatedAt: end },
          select: { id: true },
        })
        await requireRole(tx, actor, roles)
        return { user: message(user, expected), assistant: message(assistant, expected) }
      })
    },
  }
}
