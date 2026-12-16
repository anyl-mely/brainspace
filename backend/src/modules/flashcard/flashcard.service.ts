import { createHash } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { resolveTopic } from '../learning-path/learning-path.service.js'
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
import type { AiService } from '../ai/index.js'
import { confirmSource, draft, enabled } from './draft.js'
import { nextDueAt } from './schedule.js'
import type {
  AddCard,
  DueQuery,
  ReviewCard,
  ReviewStatus,
  CreateDeck,
  EditCard,
  EditDeck,
  GenerateDraft,
  ListCards,
  ListDecks,
} from './flashcard.schemas.js'

const reviewSelect = {
  id: true,
  flashcardId: true,
  rating: true,
  reviewedAt: true,
  nextDueAt: true,
  updatedAt: true,
} as const
const scheduleSelect = { updatedAt: true, dueAt: true } as const
const deckSelect = {
  id: true,
  title: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { cards: true } },
  document: { select: { id: true, ownerId: true, title: true, status: true } },
} as const
const cardSelect = {
  id: true,
  front: true,
  back: true,
  updatedAt: true,
  topic: { select: { id: true, label: true } },
} as const
function summary(
  { document, _count, ...item }: Prisma.FlashcardDeckGetPayload<{ select: typeof deckSelect }>,
  ownerId: string,
) {
  return {
    ...item,
    cardCount: _count.cards,
    document:
      document?.ownerId === ownerId && document.status !== 'DELETING'
        ? { id: document.id, title: document.title }
        : null,
  }
}
// Deterministic UUIDv8, scoped to the owner and operation. Querying the receipt
// is read-only, including after a connection drops just as the transaction commits.
function receipt(ownerId: string, key: string, deckId?: string) {
  const bytes = createHash('sha256')
    .update(JSON.stringify(['flashcard-create/v1', ownerId, deckId, key]))
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const s = bytes.toString('hex')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}
function revision(current: Date, expected: Date) {
  if (+current !== +expected) throw new AppError(409, 'CONFLICT', 'Resource changed. Reload it.')
  return new Date(Math.max(Date.now(), +current + 1))
}
async function lockDeck(tx: Tx, ownerId: string, id: string) {
  const [row] = await tx.$queryRaw<
    { updatedAt: Date }[]
  >`SELECT updated_at AS "updatedAt" FROM flashcard_decks WHERE id=${id}::uuid AND owner_id=${ownerId}::uuid FOR UPDATE`
  if (!row) throw missing()
  return row
}
async function lockCard(tx: Tx, ownerId: string, id: string) {
  const where = { id, deck: { ownerId }, topic: { ownerId } }
  const parent = await tx.flashcard.findFirst({ where, select: { deckId: true } })
  if (!parent) throw missing()
  await lockDeck(tx, ownerId, parent.deckId)
  const card = await tx.flashcard.findFirst({
    where: { ...where, deckId: parent.deckId },
    select: scheduleSelect,
  })
  if (!card) throw missing()
  return { where, ...card }
}
async function topicFor(tx: Tx, ownerId: string, c: CreateDeck['cards'][number]) {
  const topicId = await resolveTopic(tx, ownerId, c)
  if (!topicId) throw missing()
  return topicId
}

export function flashcardService(
  db: Database,
  secret: string,
  ai?: AiService,
  from?: Date,
  now = Date.now,
) {
  function scoped<T>(
    actor: AuthIdentity,
    run: (tx: Tx, ownerId: string) => Promise<T>,
    isolation?: 'RepeatableRead',
  ) {
    return write(
      db,
      actor,
      async (tx) => {
        await lockIndexSession(tx, actor)
        const result = await run(tx, actor.id)
        await requireRole(tx, actor, roles)
        return result
      },
      isolation,
    )
  }
  return {
    due(actor: AuthIdentity, query: DueQuery) {
      return scoped(
        actor,
        async (tx, ownerId) => {
          const asOf = new Date(now())
          const where = { deck: { ownerId }, topic: { ownerId }, dueAt: { lte: asOf } }
          const items = await tx.flashcard.findMany({
            where,
            ...pageArgs(query),
            orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
            select: { ...cardSelect, dueAt: true, deck: { select: { id: true, title: true } } },
          })
          const total = await tx.flashcard.count({ where })
          return { asOf, items, pagination: { ...query, total } }
        },
        'RepeatableRead',
      )
    },
    status(actor: AuthIdentity, { flashcardId, requestKey, expectedUpdatedAt }: ReviewStatus) {
      return scoped(
        actor,
        async (tx, ownerId) => {
          const card = await tx.flashcard.findFirst({
            where: { id: flashcardId, deck: { ownerId }, topic: { ownerId } },
            select: {
              updatedAt: true,
              reviews: { where: { requestKey }, select: { id: true }, take: 1 },
            },
          })
          if (!card) return { state: 'UNAVAILABLE' }
          // Absence alone can race a commit. Only a newer revision without a
          // matching receipt rules out a future write with this precondition.
          if (!card.reviews.length && card.updatedAt > expectedUpdatedAt)
            return { state: 'SUPERSEDED' }
          return { state: 'REPLAY' }
        },
        'RepeatableRead',
      )
    },
    review(actor: AuthIdentity, flashcardId: string, input: ReviewCard) {
      return scoped(actor, async (tx, ownerId) => {
        const { where, ...current } = await lockCard(tx, ownerId, flashcardId)
        const { requestKey, rating, expectedUpdatedAt, repeatOfReviewId } = input
        const existing = await tx.flashcardReview.findUnique({
          where: { flashcardId_requestKey: { flashcardId, requestKey } },
          select: reviewSelect,
        })
        if (existing) {
          if (existing.rating !== rating)
            throw new AppError(409, 'REVIEW_KEY_CONFLICT', 'Key used for another rating.')
          return { created: false, review: existing, current }
        }
        if (+current.updatedAt !== +expectedUpdatedAt)
          throw new AppError(409, 'STALE_CARD', 'Card changed. Reload it.')
        const reviewedAt = new Date(now())
        if (repeatOfReviewId) {
          // Reviews are immutable. Their revision matches the card only until the next edit or rating.
          const latest = await tx.flashcardReview.findFirst({
            where: {
              id: repeatOfReviewId,
              flashcardId,
              rating: 'AGAIN',
              updatedAt: current.updatedAt,
              nextDueAt: current.dueAt,
            },
            select: { id: true },
          })
          if (!latest) throw new AppError(409, 'INVALID_REPEAT', 'Repeat is no longer valid.')
        } else if (current.dueAt > reviewedAt) {
          throw new AppError(409, 'CARD_NOT_DUE', 'Card is not due.')
        }
        const updatedAt = new Date(Math.max(+reviewedAt, +current.updatedAt + 1))
        const dueAt = nextDueAt(reviewedAt, rating)
        const review = await tx.flashcardReview.create({
          data: { flashcardId, rating, requestKey, reviewedAt, nextDueAt: dueAt, updatedAt },
          select: reviewSelect,
        })
        const saved = await tx.flashcard.update({
          where,
          data: { dueAt, updatedAt },
          select: scheduleSelect,
        })
        return { created: true, review, current: saved }
      })
    },
    list(actor: AuthIdentity, query: ListDecks) {
      return scoped(actor, async (tx, ownerId) => {
        const { page, limit, search, receiptId } = query
        const where = {
          ownerId,
          title: searchTitle(search),
          ...(receiptId && { id: receiptId }),
        }
        const rows = await tx.flashcardDeck.findMany({
          where,
          ...pageArgs(query),
          orderBy: [...newest],
          select: deckSelect,
        })
        const total = await tx.flashcardDeck.count({ where })
        return {
          items: rows.map((d) => summary(d, ownerId)),
          pagination: { page, limit, total },
          generationEnabled: enabled(ai),
        }
      })
    },
    detail(actor: AuthIdentity, id: string, query: ListCards) {
      return scoped(actor, async (tx, ownerId) => {
        await lockDeck(tx, ownerId, id)
        const deck = await tx.flashcardDeck.findFirst({
          where: { ownerId, id },
          select: deckSelect,
        })
        if (!deck) throw missing()
        const { page, limit, receiptId } = query
        const where = {
          deckId: id,
          deck: { ownerId },
          topic: { ownerId },
          ...(receiptId && { id: receiptId }),
        }
        const cards = await tx.flashcard.findMany({
          where,
          ...pageArgs(query),
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: cardSelect,
        })
        const total = await tx.flashcard.count({ where })
        return { ...summary(deck, ownerId), cards, pagination: { page, limit, total } }
      })
    },
    generate: (actor: AuthIdentity, input: GenerateDraft, signal: AbortSignal) =>
      draft(db, actor, input, signal, secret, ai, from),
    create(actor: AuthIdentity, input: CreateDeck) {
      return scoped(actor, async (tx, ownerId) => {
        const id = receipt(ownerId, input.requestKey)
        if (input.mode === 'ai') await confirmSource(tx, actor, input, secret, from)
        else if (input.documentId) await lockSource(tx, ownerId, input.documentId)
        await tx.flashcardDeck.create({
          data: { id, ownerId, title: input.title, documentId: input.documentId ?? null },
          select: { id: true },
        })
        const data: Prisma.FlashcardCreateManyInput[] = []
        const first = Date.now()
        for (const c of input.cards) {
          const topicId = await topicFor(tx, ownerId, c)
          data.push({
            deckId: id,
            topicId,
            front: c.front,
            back: c.back,
            createdAt: new Date(first + data.length),
          })
        }
        if (data.length) await tx.flashcard.createMany({ data })
        return summary(
          await tx.flashcardDeck.findFirstOrThrow({ where: { id, ownerId }, select: deckSelect }),
          ownerId,
        )
      })
    },
    rename(actor: AuthIdentity, id: string, input: EditDeck) {
      return scoped(actor, async (tx, ownerId) => {
        const current = await lockDeck(tx, ownerId, id)
        const updatedAt = revision(current.updatedAt, input.expectedUpdatedAt)
        return summary(
          await tx.flashcardDeck.update({
            where: { id, ownerId },
            data: { title: input.title, updatedAt },
            select: deckSelect,
          }),
          ownerId,
        )
      })
    },
    remove(actor: AuthIdentity, id: string) {
      return scoped(actor, async (tx, ownerId) => {
        await lockDeck(tx, ownerId, id)
        await tx.flashcardDeck.delete({ where: { id, ownerId }, select: { id: true } })
      })
    },
    add(actor: AuthIdentity, deckId: string, input: AddCard) {
      return scoped(actor, async (tx, ownerId) => {
        await lockDeck(tx, ownerId, deckId)
        const topicId = await topicFor(tx, ownerId, input)
        return tx.flashcard.create({
          data: {
            id: receipt(ownerId, input.requestKey, deckId),
            deckId,
            front: input.front,
            back: input.back,
            topicId,
          },
          select: cardSelect,
        })
      })
    },
    edit(actor: AuthIdentity, id: string, input: EditCard) {
      return scoped(actor, async (tx, ownerId) => {
        const current = await lockCard(tx, ownerId, id)
        const updatedAt = revision(current.updatedAt, input.expectedUpdatedAt)
        const topicId = await resolveTopic(tx, ownerId, input)
        return tx.flashcard.update({
          where: current.where,
          data: {
            updatedAt,
            ...(topicId && { topicId }),
            ...(input.front && { front: input.front }),
            ...(input.back && { back: input.back }),
          },
          select: cardSelect,
        })
      })
    },
    removeCard(actor: AuthIdentity, id: string) {
      return scoped(actor, async (tx, ownerId) => {
        const { where } = await lockCard(tx, ownerId, id)
        await tx.flashcard.delete({ where, select: { id: true } })
      })
    },
  }
}
