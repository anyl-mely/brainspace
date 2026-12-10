import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { AppError } from '../../shared/app-error.js'
import type {
  CatalogQuery,
  CreateCourseInput,
  InstructorQuery,
  UpdateCourseInput,
} from './course.schemas.js'

export const publicSelect = {
  id: true,
  title: true,
  description: true,
  category: true,
  level: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  instructor: { select: { displayName: true } },
  _count: { select: { chapters: true } },
} satisfies Prisma.CourseSelect
export const managedSelect = {
  ...publicSelect,
  instructorId: true,
  moderationReason: true,
  _count: { select: { chapters: true, enrollments: true } },
} satisfies Prisma.CourseSelect

type PublicRow = Prisma.CourseGetPayload<{ select: typeof publicSelect }>
type ManagedRow = Prisma.CourseGetPayload<{ select: typeof managedSelect }>
export function publicDto(row: PublicRow) {
  // Explicit allowlist: even when passed a managed row, no private field is serialized.
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    level: row.level,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    instructor: { displayName: row.instructor.displayName },
    chapterCount: row._count.chapters,
  }
}
export function managedDto(row: ManagedRow) {
  return {
    ...publicDto(row),
    instructorId: row.instructorId,
    moderationReason: row.moderationReason,
    enrollmentCount: row._count.enrollments,
  }
}

export async function latestLifecycleEvent(tx: Prisma.TransactionClient, courseId: string) {
  const events = await tx.courseModerationLog.findMany({
    where: { courseId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 2,
    select: {
      actorId: true,
      actorRole: true,
      beforeStatus: true,
      afterStatus: true,
      createdAt: true,
    },
  })
  const latest = events[0]
  if (!latest) return null
  // UUID order is not chronology when millisecond timestamps tie. Fail closed
  // rather than trusting a potentially older approval or archive record.
  if (events[1]?.createdAt.getTime() === latest.createdAt.getTime()) return undefined
  return latest
}

export async function canLearnCourse(
  tx: Prisma.TransactionClient,
  course: { id: string; status: string },
) {
  if (course.status === 'PUBLISHED') return true
  if (course.status !== 'ARCHIVED') return false
  const event = await latestLifecycleEvent(tx, course.id)
  // v1.0 archives had no archive event, and could only originate from PUBLISHED.
  // Preserve existing learner access for this legacy state, but never expose a
  // recorded PENDING archive or a course with contradictory lifecycle history.
  if (event === undefined) return false
  if (event === null || event.afterStatus === 'PUBLISHED') return true
  return event.afterStatus === 'ARCHIVED' && event.beforeStatus === 'PUBLISHED'
}

export function nextCourseRevision(previous: Date) {
  return new Date(Math.max(Date.now(), previous.getTime() + 1))
}

export function notFound() {
  return new AppError(404, 'NOT_FOUND', 'Course not found.')
}
export function conflict(message: string) {
  return new AppError(409, 'CONFLICT', message)
}
export function hasCode(error: unknown, code: string) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code
}
// Prisma contains uses a SQL LIKE/ILIKE pattern; search input is treated as literal text.
export function escapeCourseSearch(value: string) {
  return value.replace(/[\\%_]/g, '\\$&')
}
export function filter(query: CatalogQuery): Prisma.CourseWhereInput {
  return {
    ...(query.search
      ? { title: { contains: escapeCourseSearch(query.search), mode: 'insensitive' } }
      : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.level ? { level: query.level } : {}),
  }
}

function errorRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined
}

function isRetrySqlState(value: unknown): boolean {
  return value === '40001' || value === '40P01'
}

function isAdapterWriteConflict(value: unknown): boolean {
  const cause = errorRecord(errorRecord(value)?.cause)
  return (
    cause?.kind === 'TransactionWriteConflict' ||
    isRetrySqlState(cause?.originalCode) ||
    isRetrySqlState(cause?.code)
  )
}

function isRetryableCourseWriteConflict(error: unknown): boolean {
  const record = errorRecord(error)
  if (!record) return false

  // ORM errors and direct PostgreSQL driver errors.
  if (record.code === 'P2034' || isRetrySqlState(record.code)) return true
  if (record.name === 'DriverAdapterError') return isAdapterWriteConflict(record)

  // Raw SQL errors may be wrapped by Prisma's driver adapter instead of
  // exposing the PostgreSQL SQLSTATE directly in meta.code.
  if (record.code !== 'P2010' && record.code !== 'P2039') return false
  const meta = errorRecord(record.meta)
  if (isRetrySqlState(meta?.code) || isAdapterWriteConflict(meta?.driverAdapterError)) {
    return true
  }

  // Compatibility fallback for Prisma's documented raw-query error format.
  // Never retry arbitrary P2010 errors or match free-form SQL error messages.
  return (
    record.code === 'P2010' &&
    typeof record.message === 'string' &&
    /(?:^|\n)\s*Raw query failed\. Code: `(?:40001|40P01)`\./.test(record.message)
  )
}

export async function serialWrite<T>(
  db: Database,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(operation, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (!isRetryableCourseWriteConflict(error)) throw error
      if (attempt === 2) throw conflict('Course was changed concurrently. Refresh and retry.')
      // Start a fresh transaction/snapshot; never retry a statement in an aborted transaction.
    }
  }
  throw conflict('Course was changed concurrently. Refresh and retry.')
}

export async function requireRole(
  tx: Prisma.TransactionClient,
  identity: AuthIdentity,
  roles: readonly AuthIdentity['role'][],
) {
  // Recheck persisted session/role inside the write transaction, not JWT claims or request body.
  const session = await tx.session.findFirst({
    where: {
      id: identity.sessionId,
      userId: identity.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
    },
    select: { user: { select: { role: true } } },
  })
  if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
  if (!roles.includes(session.user.role)) throw new AppError(403, 'FORBIDDEN', 'Access denied.')
}

export async function lockOwnedDraft(
  tx: Prisma.TransactionClient,
  id: string,
  instructorId: string,
) {
  // Future chapter/lesson, moderation and enrollment writes must serialize on this same parent row.
  // Never interpolate SQL identifiers or untrusted values into raw SQL strings.
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM courses WHERE id = ${id}::uuid AND instructor_id = ${instructorId}::uuid FOR UPDATE
  `
  if (!rows.length) throw notFound()
  const row = await tx.course.findUniqueOrThrow({ where: { id }, select: managedSelect })
  if (row.status !== 'DRAFT') throw conflict('Only draft courses can be edited or deleted.')
  // Force a parent row version change so serializable transactions with an older
  // snapshot retry instead of allocating an already used sibling position.
  await tx.$executeRaw`UPDATE courses SET updated_at = updated_at WHERE id = ${id}::uuid`
  return row
}

export function createCourseService(db: Database) {
  return {
    async catalog(query: CatalogQuery) {
      const where: Prisma.CourseWhereInput = { ...filter(query), status: 'PUBLISHED' }
      const [items, total] = await db.$transaction(
        [
          db.course.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: publicSelect,
          }),
          db.course.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return {
        items: items.map(publicDto),
        pagination: { page: query.page, limit: query.limit, total },
      }
    },
    async detail(id: string, identity: AuthIdentity | undefined) {
      return db.$transaction(
        async (tx) => {
          const visibility: Prisma.CourseWhereInput[] = [{ status: 'PUBLISHED' }]
          if (identity?.role === 'INSTRUCTOR') visibility.push({ instructorId: identity.id })
          if (identity && (identity.role === 'STUDENT' || identity.role === 'INSTRUCTOR')) {
            visibility.push({ status: 'ARCHIVED', enrollments: { some: { userId: identity.id } } })
          }
          const where: Prisma.CourseWhereInput =
            identity?.role === 'ADMIN' ? { id } : { id, OR: visibility }
          const row = await tx.course.findFirst({ where, select: managedSelect })
          if (!row) throw notFound()
          const manages =
            identity?.role === 'ADMIN' ||
            (identity?.role === 'INSTRUCTOR' && identity.id === row.instructorId)
          if (!manages && !(await canLearnCourse(tx, row))) throw notFound()
          return manages ? managedDto(row) : publicDto(row)
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    async listOwned(identity: AuthIdentity, query: InstructorQuery) {
      const where: Prisma.CourseWhereInput = {
        ...filter(query),
        instructorId: identity.id,
        ...(query.status ? { status: query.status } : {}),
      }
      const [items, total] = await db.$transaction(
        [
          db.course.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: managedSelect,
          }),
          db.course.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return {
        items: items.map(managedDto),
        pagination: { page: query.page, limit: query.limit, total },
      }
    },
    async create(identity: AuthIdentity, input: CreateCourseInput) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, ['INSTRUCTOR'])
        const row = await tx.course.create({
          data: {
            instructorId: identity.id,
            status: 'DRAFT',
            title: input.title,
            description: input.description ?? '',
            category: input.category,
            level: input.level,
          },
          select: managedSelect,
        })
        return managedDto(row)
      })
    },
    async update(identity: AuthIdentity, id: string, input: UpdateCourseInput) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, ['INSTRUCTOR'])
        const row = await lockOwnedDraft(tx, id, identity.id)
        const data: Prisma.CourseUpdateInput = {
          updatedAt: nextCourseRevision(row.updatedAt),
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.level !== undefined ? { level: input.level } : {}),
        }
        return managedDto(await tx.course.update({ where: { id }, data, select: managedSelect }))
      })
    },
    async remove(identity: AuthIdentity, id: string) {
      try {
        await serialWrite(db, async (tx) => {
          await requireRole(tx, identity, ['INSTRUCTOR'])
          const row = await lockOwnedDraft(tx, id, identity.id)
          if (row._count.enrollments > 0)
            throw conflict(
              'Courses with enrollments cannot be deleted. Archive the course instead.',
            )
          await tx.course.delete({ where: { id } })
        })
      } catch (error) {
        // Restrictive foreign keys are the final defense against concurrent enrollment or dependent records.
        if (hasCode(error, 'P2003'))
          throw conflict('Course has dependent records and cannot be deleted.')
        throw error
      }
    },
  }
}
