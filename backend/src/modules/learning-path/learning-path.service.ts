import { receiptUuid } from '../../shared/receipt.js'
import { lockIndexSession, roles } from '../library/library-db.js'
import type { Database } from '../../database/client.js'
import type { Prisma, LearningItemStatus } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import {
  normalizeLabel,
  type PathQuery,
  type PathInput,
  type ConfirmPath,
  type ItemInput,
  type ItemPatch,
  type PathPatch,
} from './learning-path.schemas.js'

type Tx = Prisma.TransactionClient
const topicSelect = { id: true, label: true } as const
const pathSelect = {
  id: true,
  title: true,
  goal: true,
  level: true,
  targetDays: true,
  minutesPerDay: true,
  createdAt: true,
  updatedAt: true,
} as const
const summarySelect = { ...pathSelect, items: { select: { status: true } } } as const
const itemSelect = {
  id: true,
  pathId: true,
  title: true,
  description: true,
  estimatedMinutes: true,
  sortOrder: true,
  status: true,
  topicId: true,
  topic: { select: topicSelect },
} as const
const newest = [{ createdAt: 'desc' }, { id: 'desc' }] as const
const missing = () => new AppError(404, 'NOT_FOUND', 'Resource not found.')
const conflict = () => new AppError(409, 'CONFLICT', 'Learning path changed. Reload and retry.')
const literal = (value: string) => value.replace(/[\\%_]/g, '\\$&')

export function progressOf(items: readonly { status: LearningItemStatus }[]) {
  const total = items.length
  const completed = items.filter((item) => item.status === 'COMPLETED').length
  const status: LearningItemStatus =
    total > 0 && completed === total
      ? 'COMPLETED'
      : items.some((item) => item.status !== 'NOT_STARTED')
        ? 'IN_PROGRESS'
        : 'NOT_STARTED'
  return { status, completed, total, progress: total === 0 ? 0 : (completed / total) * 100 }
}

function summary({
  items,
  ...path
}: Prisma.LearningPathGetPayload<{ select: typeof summarySelect }>) {
  return { ...path, ...progressOf(items) }
}

// Apply the same predicates before counting and paging, including the empty path.
function statusFilter(status: PathQuery['status']): Prisma.LearningPathWhereInput {
  switch (status) {
    case 'NOT_STARTED':
      return { items: { every: { status: 'NOT_STARTED' } } }
    case 'COMPLETED':
      return { items: { some: {}, every: { status: 'COMPLETED' } } }
    case 'IN_PROGRESS':
      return {
        AND: [
          { items: { some: { status: { not: 'NOT_STARTED' } } } },
          { items: { some: { status: { not: 'COMPLETED' } } } },
        ],
      }
    default:
      return {}
  }
}

async function canonicalTopic(tx: Tx, ownerId: string, label: string) {
  const key = { ownerId, normalizedName: label.toLowerCase() }
  // ON CONFLICT DO NOTHING waits for a competing insert. ReadCommitted sees the
  // winning row in the next statement and preserves the first display label.
  const inserted = await tx.topic.createMany({ data: [{ ...key, label }], skipDuplicates: true })
  const data = await tx.topic.findUniqueOrThrow({
    where: { ownerId_normalizedName: key },
    select: topicSelect,
  })
  return { data, created: inserted.count === 1 }
}

export async function resolveTopic(
  tx: Tx,
  ownerId: string,
  input: Pick<ItemPatch, 'topicLabel' | 'topicId'>,
) {
  if (input.topicLabel) return (await canonicalTopic(tx, ownerId, input.topicLabel)).data.id
  if (input.topicId) {
    const topic = await tx.topic.findFirst({
      where: { id: input.topicId, ownerId },
      select: { id: true },
    })
    if (!topic) throw missing()
    return topic.id
  }
}

async function write<T>(db: Database, actor: AuthIdentity, operation: (tx: Tx) => Promise<T>) {
  try {
    return await db.$transaction(
      async (tx) => {
        await requireRole(tx, actor, ['STUDENT', 'INSTRUCTOR'])
        return operation(tx)
      },
      { isolationLevel: 'ReadCommitted' },
    )
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      if (error.code === 'P2025') throw missing()
      if (error.code === 'P2002' || error.code === 'P2034') throw conflict()
    }
    throw error
  }
}

// Every mutation of a path or its children takes this lock first. Subsequent
// statements see the committed siblings even after waiting for another writer.
async function lockPath(tx: Tx, ownerId: string, pathId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM learning_paths WHERE id=${pathId}::uuid AND owner_id=${ownerId}::uuid FOR UPDATE
  `
  if (!rows.length) throw missing()
}
async function lockItemParent(tx: Tx, ownerId: string, id: string) {
  const item = await tx.learningPathItem.findFirst({
    where: { id, path: { ownerId } },
    select: { pathId: true },
  })
  if (!item) throw missing()
  await lockPath(tx, ownerId, item.pathId)
  return item.pathId
}

export const pathReceipt = (owner: string, key: string) =>
  receiptUuid(['learning-path-create/v1', owner, key])

async function confirm(tx: Tx, actor: AuthIdentity, input: ConfirmPath) {
  const ownerId = actor.id
  // Same lock order as shared AI dispatch. Serialize even across two sessions
  // before testing for a receipt that may not exist yet.
  await tx.$queryRaw`SELECT id FROM users WHERE id=${ownerId}::uuid FOR NO KEY UPDATE`
  await lockIndexSession(tx, actor)
  await requireRole(tx, actor, roles)
  const { title, goal, level, targetDays, minutesPerDay, items, requestKey } = input
  const id = pathReceipt(ownerId, requestKey)
  const prior = await tx.learningPath.findFirst({ where: { id, ownerId }, select: summarySelect })
  if (prior) return summary(prior)
  const path = await tx.learningPath.create({
    data: { id, ownerId, title, goal, level, targetDays, minutesPerDay },
    select: pathSelect,
  })
  const resolved = new Map<string, string>()
  const rows = []
  for (const [sortOrder, item] of items.entries()) {
    const key = item.topicId ? 'id:' + item.topicId : 'label:' + item.topicLabel!.toLowerCase()
    let topicId = resolved.get(key)
    if (!topicId) {
      topicId = await resolveTopic(tx, ownerId, item)
      if (!topicId) throw missing()
      resolved.set(key, topicId)
    }
    rows.push({
      pathId: id,
      topicId,
      sortOrder,
      title: item.title,
      description: item.description,
      estimatedMinutes: item.estimatedMinutes,
      status: 'NOT_STARTED' as const,
    })
  }
  await tx.learningPathItem.createMany({ data: rows })
  await requireRole(tx, actor, roles)
  return { ...path, ...progressOf(rows) }
}

export function createLearningPathService(db: Database) {
  return {
    list({ id: ownerId }: AuthIdentity, query: PathQuery) {
      const { page, limit, search, level, status } = query
      const where: Prisma.LearningPathWhereInput = {
        ownerId,
        ...statusFilter(status),
        ...(level ? { level } : {}),
        ...(search ? { title: { contains: literal(search), mode: 'insensitive' } } : {}),
      }
      return db.$transaction(
        async (tx) => {
          const total = await tx.learningPath.count({ where })
          const rows = await tx.learningPath.findMany({
            where,
            orderBy: [...newest],
            skip: (page - 1) * limit,
            take: limit,
            select: summarySelect,
          })
          return { items: rows.map(summary), pagination: { page, limit, total } }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    detail({ id: ownerId }: AuthIdentity, id: string) {
      return db.$transaction(
        async (tx) => {
          const path = await tx.learningPath.findFirst({
            where: { id, ownerId, items: { every: { topic: { ownerId } } } },
            select: { ...pathSelect, items: { orderBy: { sortOrder: 'asc' }, select: itemSelect } },
          })
          if (!path) throw missing()
          return { ...path, ...progressOf(path.items) }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    confirm(actor: AuthIdentity, input: ConfirmPath) {
      return write(db, actor, (tx) => confirm(tx, actor, input))
    },
    create(actor: AuthIdentity, input: PathInput) {
      return write(db, actor, async (tx) =>
        summary(
          await tx.learningPath.create({
            data: { ...input, ownerId: actor.id },
            select: summarySelect,
          }),
        ),
      )
    },
    update(actor: AuthIdentity, id: string, input: PathPatch) {
      return write(db, actor, async (tx) => {
        await lockPath(tx, actor.id, id)
        return summary(
          await tx.learningPath.update({
            where: { id, ownerId: actor.id },
            data: {
              ...(input.title !== undefined && { title: input.title }),
              ...(input.goal !== undefined && { goal: input.goal }),
              ...(input.level !== undefined && { level: input.level }),
              ...(input.targetDays !== undefined && { targetDays: input.targetDays }),
              ...(input.minutesPerDay !== undefined && { minutesPerDay: input.minutesPerDay }),
            },
            select: summarySelect,
          }),
        )
      })
    },
    remove(actor: AuthIdentity, id: string) {
      return write(db, actor, async (tx) => {
        await lockPath(tx, actor.id, id)
        await tx.learningPath.delete({ where: { id, ownerId: actor.id }, select: { id: true } })
      })
    },
    topics({ id: ownerId }: AuthIdentity, { search, page, limit }: PathQuery) {
      const where = {
        ownerId,
        ...(search
          ? { normalizedName: { contains: literal(normalizeLabel(search).toLowerCase()) } }
          : {}),
      }
      return db.$transaction(
        async (tx) => {
          const total = await tx.topic.count({ where })
          const items = await tx.topic.findMany({
            where,
            select: topicSelect,
            orderBy: [...newest],
            skip: (page - 1) * limit,
            take: limit,
          })
          return { items, pagination: { page, limit, total } }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    topic(actor: AuthIdentity, label: string) {
      return write(db, actor, (tx) => canonicalTopic(tx, actor.id, label))
    },
    addItem(actor: AuthIdentity, pathId: string, input: ItemInput) {
      return write(db, actor, async (tx) => {
        await lockPath(tx, actor.id, pathId)
        const last = await tx.learningPathItem.findFirst({
          where: { pathId },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        })
        const sortOrder = (last?.sortOrder ?? -1) + 1
        if (sortOrder > 2147483647) throw conflict()
        const topicId = await resolveTopic(tx, actor.id, input)
        if (!topicId) throw missing()
        const { title, description = '', estimatedMinutes = 0, status = 'NOT_STARTED' } = input
        return tx.learningPathItem.create({
          data: { pathId, topicId, sortOrder, title, description, estimatedMinutes, status },
          select: itemSelect,
        })
      })
    },
    updateItem(actor: AuthIdentity, id: string, input: ItemPatch) {
      return write(db, actor, async (tx) => {
        const pathId = await lockItemParent(tx, actor.id, id)
        const topicId = await resolveTopic(tx, actor.id, input)
        const { title, description, estimatedMinutes, status } = input
        return tx.learningPathItem.update({
          where: { id, pathId, topic: { ownerId: actor.id } },
          data: {
            ...(title !== undefined && { title }),
            ...(description !== undefined && { description }),
            ...(estimatedMinutes !== undefined && { estimatedMinutes }),
            ...(status !== undefined && { status }),
            ...(topicId && { topicId }),
          },
          select: itemSelect,
        })
      })
    },
    removeItem(actor: AuthIdentity, id: string) {
      return write(db, actor, async (tx) => {
        const pathId = await lockItemParent(tx, actor.id, id)
        await tx.learningPathItem.delete({ where: { id, pathId }, select: { id: true } })
      })
    },
    reorder(actor: AuthIdentity, pathId: string, ids: string[]) {
      return write(db, actor, async (tx) => {
        await lockPath(tx, actor.id, pathId)
        const rows = await tx.learningPathItem.findMany({
          where: { pathId },
          select: { id: true, sortOrder: true },
        })
        const members = new Set(ids)
        if (
          members.size !== ids.length ||
          rows.length !== ids.length ||
          rows.some((row) => !members.has(row.id))
        )
          throw conflict()
        if (!rows.length) return
        // Move all positions out of the way before assigning 0..n-1. Neither
        // UPDATE depends on the physical row order of the unique index.
        const offset = rows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1
        if (offset + ids.length - 1 > 2147483647) throw conflict()
        for (const base of [offset, 0]) {
          const changed = await tx.$executeRaw`
            UPDATE learning_path_items AS item
            SET sort_order = (ordering.position - 1 + ${base})::int, updated_at = NOW()
            FROM unnest(${ids}::uuid[]) WITH ORDINALITY AS ordering(id,position)
            WHERE item.path_id=${pathId}::uuid AND item.id=ordering.id
          `
          if (changed !== ids.length) throw conflict()
        }
      })
    },
  }
}
