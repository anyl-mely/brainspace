import type { Database } from '../../database/client.js'
import type { Prisma, CourseStatus, UserRole } from '../../generated/prisma/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import {
  maxLessonsPerChapter,
  type LessonInput,
  type LessonPatch,
  type InstructorQuery,
  type PageQuery,
  type MoveLessonInput,
} from './course.schemas.js'
import { moveDraftLesson } from './lesson-move.js'
import {
  latestLifecycleEvent,
  canLearnCourse,
  conflict,
  filter,
  lockOwnedDraft,
  managedDto,
  managedSelect,
  notFound,
  nextCourseRevision,
  requireRole,
  serialWrite,
} from './course.service.js'

const chapterSelect = {
  id: true,
  title: true,
  sortOrder: true,
  courseId: true,
} satisfies Prisma.ChapterSelect
const lessonSelect = {
  id: true,
  chapterId: true,
  title: true,
  sortOrder: true,
  markdown: true,
  videoUrl: true,
} satisfies Prisma.LessonSelect
export const outlineSelect = {
  id: true,
  title: true,
  status: true,
  instructorId: true,
  chapters: {
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      title: true,
      sortOrder: true,
      lessons: {
        orderBy: { sortOrder: 'asc' },
        select: { id: true, title: true, sortOrder: true },
      },
    },
  },
} satisfies Prisma.CourseSelect

export async function lockCourse(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM courses WHERE id = ${id}::uuid FOR UPDATE`
  if (!rows.length) throw notFound()
  await tx.$executeRaw`UPDATE courses SET updated_at = updated_at WHERE id = ${id}::uuid`
  return tx.course.findUniqueOrThrow({ where: { id }, select: managedSelect })
}
export function percentage(completed: number, total: number) {
  if (
    !Number.isSafeInteger(completed) ||
    !Number.isSafeInteger(total) ||
    completed < 0 ||
    completed > total
  )
    throw new RangeError('Invalid course progress counts')
  if (completed === 0) return 0
  if (completed === total) return 100
  return Math.min(99, Math.max(1, Math.round((completed / total) * 100)))
}
export function canTransition(status: string, target: string, admin: boolean) {
  if (admin) {
    return (
      (status === 'PENDING' &&
        (target === 'PUBLISHED' || target === 'REJECTED' || target === 'ARCHIVED')) ||
      (status === 'PUBLISHED' && target === 'ARCHIVED') ||
      (status === 'ARCHIVED' && target === 'DRAFT')
    )
  }
  return (
    (status === 'DRAFT' && target === 'PENDING') ||
    ((status === 'REJECTED' || status === 'PUBLISHED') && target === 'DRAFT') ||
    (status === 'PUBLISHED' && target === 'ARCHIVED') ||
    (status === 'ARCHIVED' && target === 'DRAFT')
  )
}
export function validateOrder(existing: readonly string[], ordered: readonly string[]) {
  if (
    existing.length !== ordered.length ||
    new Set(ordered).size !== ordered.length ||
    !ordered.every((id) => existing.includes(id))
  )
    throw conflict('Order must contain every sibling exactly once.')
}
async function chapterOwner(tx: Prisma.TransactionClient, id: string, identity: AuthIdentity) {
  const chapter = await tx.chapter.findUnique({ where: { id }, select: chapterSelect })
  if (!chapter) throw notFound()
  const course = await lockOwnedDraft(tx, chapter.courseId, identity.id)
  return { chapter, course }
}
async function lessonOwner(tx: Prisma.TransactionClient, id: string, identity: AuthIdentity) {
  const lesson = await tx.lesson.findUnique({ where: { id }, select: lessonSelect })
  if (!lesson) throw notFound()
  return { lesson, ...(await chapterOwner(tx, lesson.chapterId, identity)) }
}
function pagination(query: PageQuery, total: number) {
  return { page: query.page, limit: query.limit, total }
}
// Protect every existing progress row and any storage attachment. Enrollment alone
// is not a dependency of a specific lesson. Keep this predicate shared by reads and writes.
const protectedLesson: Prisma.LessonWhereInput = {
  OR: [{ progress: { some: {} } }, { attachmentKey: { not: null } }],
}

export function createCourseContentService(db: Database) {
  const write = <T>(
    identity: AuthIdentity,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ) =>
    serialWrite(db, async (tx) => {
      await requireRole(tx, identity, ['INSTRUCTOR'])
      return operation(tx)
    })
  async function recordLifecycle(
    tx: Prisma.TransactionClient,
    identity: AuthIdentity,
    row: { id: string; title: string; status: CourseStatus },
    afterStatus: CourseStatus,
    reason: string,
  ) {
    await tx.courseModerationLog.create({
      data: {
        actorId: identity.id,
        actorRole: identity.role as UserRole,
        courseId: row.id,
        courseTitle: row.title,
        beforeStatus: row.status,
        afterStatus,
        reason: reason.trim().slice(0, 1000),
      },
    })
  }
  async function canInstructorRestore(
    tx: Prisma.TransactionClient,
    identity: AuthIdentity,
    row: { id: string; instructorId: string; status: CourseStatus },
  ) {
    if (
      identity.role !== 'INSTRUCTOR' ||
      row.instructorId !== identity.id ||
      row.status !== 'ARCHIVED'
    )
      return false
    // Check the latest lifecycle event, including an Admin archive from PENDING.
    // Missing history is not evidence of instructor ownership of the archive.
    const archive = await latestLifecycleEvent(tx, row.id)
    return (
      archive?.afterStatus === 'ARCHIVED' &&
      archive.beforeStatus === 'PUBLISHED' &&
      archive.actorRole === 'INSTRUCTOR' &&
      archive.actorId === identity.id
    )
  }
  async function permission(tx: Prisma.TransactionClient, id: string, identity: AuthIdentity) {
    const row = await tx.course.findUnique({
      where: { id },
      select: { id: true, status: true, instructorId: true },
    })
    if (!row) throw notFound()
    const manager =
      (identity.role === 'ADMIN' && row.status !== 'DRAFT') ||
      (identity.role === 'INSTRUCTOR' && row.instructorId === identity.id)
    if (manager) return { enrollmentId: null, manager: true }
    if (!(await canLearnCourse(tx, row))) throw notFound()
    const enrollment = await tx.enrollment.findUnique({
      where: { userId_courseId: { userId: identity.id, courseId: id } },
      select: { id: true },
    })
    if (!enrollment) throw notFound()
    return { enrollmentId: enrollment.id, manager: false }
  }
  return {
    async outline(identity: AuthIdentity, id: string) {
      return db.$transaction(
        async (tx) => {
          const access = await permission(tx, id, identity)
          const row = await tx.course.findUniqueOrThrow({ where: { id }, select: outlineSelect })
          const completed = access.enrollmentId
            ? await tx.lessonProgress.findMany({
                where: { enrollmentId: access.enrollmentId, lesson: { chapter: { courseId: id } } },
                select: { lessonId: true },
              })
            : []
          const total = row.chapters.reduce((sum, chapter) => sum + chapter.lessons.length, 0)

          const blocked =
            row.status === 'DRAFT' &&
            identity.role === 'INSTRUCTOR' &&
            row.instructorId === identity.id
              ? await tx.lesson.findMany({
                  where: { chapter: { courseId: id }, ...protectedLesson },
                  select: { id: true, chapterId: true },
                })
              : undefined
          const deletionPolicy =
            blocked === undefined
              ? undefined
              : {
                  blockedLessonIds: blocked.map((item) => item.id),
                  blockedChapterIds: [...new Set(blocked.map((item) => item.chapterId))],
                }
          return {
            id: row.id,
            title: row.title,
            status: row.status,
            chapters: row.chapters,
            completedIds: completed.map((item) => item.lessonId),
            total,
            progress: percentage(completed.length, total),
            canManage: access.manager,
            deletionPolicy,
            canRestore: await canInstructorRestore(tx, identity, row),
          }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    async lesson(identity: AuthIdentity, id: string) {
      return db.$transaction(
        async (tx) => {
          const row = await tx.lesson.findUnique({
            where: { id },
            select: { ...lessonSelect, chapter: { select: { courseId: true } } },
          })
          if (!row) throw notFound()
          const access = await permission(tx, row.chapter.courseId, identity)
          const completed = access.enrollmentId
            ? !!(await tx.lessonProgress.findUnique({
                where: {
                  enrollmentId_lessonId: { enrollmentId: access.enrollmentId, lessonId: id },
                },
              }))
            : false
          // Legacy attachment keys are never serialized or interpreted as public URLs.
          return {
            id: row.id,
            chapterId: row.chapterId,
            courseId: row.chapter.courseId,
            title: row.title,
            markdown: row.markdown,
            videoUrl: row.videoUrl,
            sortOrder: row.sortOrder,
            completed,
            canComplete: !!access.enrollmentId,
          }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    createChapter(identity: AuthIdentity, id: string, title: string) {
      return write(identity, async (tx) => {
        await lockOwnedDraft(tx, id, identity.id)
        const siblings = await tx.chapter.findMany({
          where: { courseId: id },
          select: { sortOrder: true },
          orderBy: { sortOrder: 'desc' },
        })
        if (siblings.length >= 100) throw conflict('Chapter limit reached.')
        return tx.chapter.create({
          data: { courseId: id, title, sortOrder: (siblings[0]?.sortOrder ?? 0) + 1 },
          select: chapterSelect,
        })
      })
    },
    updateChapter(identity: AuthIdentity, id: string, title: string) {
      return write(identity, async (tx) => {
        await chapterOwner(tx, id, identity)
        return tx.chapter.update({ where: { id }, data: { title }, select: chapterSelect })
      })
    },
    deleteChapter(identity: AuthIdentity, id: string) {
      return write(identity, async (tx) => {
        await chapterOwner(tx, id, identity)
        if (
          await tx.lesson.findFirst({
            where: { chapterId: id, ...protectedLesson },
            select: { id: true },
          })
        )
          throw conflict('Cannot delete content with learning progress or attached resources.')
        await tx.chapter.delete({ where: { id } })
      })
    },
    reorderChapters(identity: AuthIdentity, id: string, orderedIds: string[]) {
      return write(identity, async (tx) => {
        await lockOwnedDraft(tx, id, identity.id)
        const rows = await tx.chapter.findMany({
          where: { courseId: id },
          select: { id: true, sortOrder: true },
        })
        validateOrder(
          rows.map((row) => row.id),
          orderedIds,
        )
        const offset = Math.max(0, ...rows.map((row) => row.sortOrder)) + rows.length + 1
        // Temporary disjoint range, then canonical 1-based order. Unique constraint never sees duplicates.
        for (const [index, key] of orderedIds.entries())
          await tx.chapter.update({ where: { id: key }, data: { sortOrder: offset + index } })
        for (const [index, key] of orderedIds.entries())
          await tx.chapter.update({ where: { id: key }, data: { sortOrder: index + 1 } })
      })
    },
    createLesson(identity: AuthIdentity, id: string, input: LessonInput) {
      return write(identity, async (tx) => {
        await chapterOwner(tx, id, identity)
        const siblings = await tx.lesson.findMany({
          where: { chapterId: id },
          select: { sortOrder: true },
          orderBy: { sortOrder: 'desc' },
        })
        if (siblings.length >= maxLessonsPerChapter) throw conflict('Lesson limit reached.')
        return tx.lesson.create({
          data: {
            chapterId: id,
            title: input.title,
            markdown: input.markdown ?? '',
            videoUrl: input.videoUrl ?? null,
            sortOrder: (siblings[0]?.sortOrder ?? 0) + 1,
          },
          select: lessonSelect,
        })
      })
    },
    updateLesson(identity: AuthIdentity, id: string, input: LessonPatch) {
      return write(identity, async (tx) => {
        await lessonOwner(tx, id, identity)
        return tx.lesson.update({
          where: { id },
          data: {
            ...(input.title !== undefined ? { title: input.title } : {}),
            ...(input.markdown !== undefined ? { markdown: input.markdown } : {}),
            ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}),
          },
          select: lessonSelect,
        })
      })
    },
    deleteLesson(identity: AuthIdentity, id: string) {
      return write(identity, async (tx) => {
        await lessonOwner(tx, id, identity)
        if (await tx.lesson.findFirst({ where: { id, ...protectedLesson }, select: { id: true } }))
          throw conflict('Cannot delete content with learning progress or attached resources.')
        await tx.lesson.delete({ where: { id } })
      })
    },
    moveLesson(
      identity: AuthIdentity,
      courseId: string,
      lessonId: string,
      input: MoveLessonInput,
      requestId?: string,
    ) {
      return write(identity, async (tx) => {
        await lockOwnedDraft(tx, courseId, identity.id)
        const sourceIndex = await moveDraftLesson(tx, courseId, lessonId, input)
        await tx.courseContentEvent.create({
          data: {
            eventType: 'LESSON_MOVED',
            actorId: identity.id,
            courseId,
            lessonId,
            sourceChapterId: input.sourceChapterId,
            destinationChapterId: input.destinationChapterId,
            sourceIndex,
            destinationIndex: input.destinationIndex,
            requestId: requestId ?? null,
          },
          select: { id: true },
        })
      })
    },
    reorderLessons(identity: AuthIdentity, id: string, orderedIds: string[]) {
      return write(identity, async (tx) => {
        await chapterOwner(tx, id, identity)
        const rows = await tx.lesson.findMany({
          where: { chapterId: id },
          select: { id: true, sortOrder: true },
        })
        validateOrder(
          rows.map((row) => row.id),
          orderedIds,
        )
        const offset = Math.max(0, ...rows.map((row) => row.sortOrder)) + rows.length + 1
        for (const [index, key] of orderedIds.entries())
          await tx.lesson.update({ where: { id: key }, data: { sortOrder: offset + index } })
        for (const [index, key] of orderedIds.entries())
          await tx.lesson.update({ where: { id: key }, data: { sortOrder: index + 1 } })
      })
    },
    transition(
      identity: AuthIdentity,
      id: string,
      target: 'PENDING' | 'DRAFT' | 'ARCHIVED',
      reason?: string,
    ) {
      return write(identity, async (tx) => {
        const row = await lockCourse(tx, id)
        if (row.instructorId !== identity.id) throw notFound()
        if (row.status === 'ARCHIVED' || !canTransition(row.status, target, false))
          throw conflict('Invalid course transition.')
        if (target === 'PENDING') {
          const lessons = await tx.lesson.count({ where: { chapter: { courseId: id } } })
          if (!lessons) throw conflict('Course must have at least one lesson.')
        }
        const updated = await tx.course.update({
          where: { id },
          data: {
            status: target,
            moderationReason: null,
            updatedAt: nextCourseRevision(row.updatedAt),
          },
          select: managedSelect,
        })
        if (target === 'ARCHIVED')
          await recordLifecycle(
            tx,
            identity,
            row,
            'ARCHIVED',
            reason?.trim() || 'Giảng viên lưu trữ khóa học.',
          )
        return managedDto(updated)
      })
    },
    restoreInstructor(identity: AuthIdentity, id: string, reason?: string) {
      return write(identity, async (tx) => {
        const row = await lockCourse(tx, id)
        if (row.instructorId !== identity.id) throw notFound()
        if (row.status !== 'ARCHIVED') throw conflict('Only archived courses can be restored.')
        if (!(await canInstructorRestore(tx, identity, row)))
          throw conflict('Only the instructor who last archived this course can restore it.')
        const updated = await tx.course.update({
          where: { id },
          data: {
            status: 'DRAFT',
            moderationReason: null,
            updatedAt: nextCourseRevision(row.updatedAt),
          },
          select: managedSelect,
        })
        await recordLifecycle(
          tx,
          identity,
          row,
          'DRAFT',
          reason?.trim() || 'Giảng viên khôi phục khóa học về bản nháp.',
        )
        return managedDto(updated)
      })
    },
    async moderationList(query: InstructorQuery) {
      const where: Prisma.CourseWhereInput = { ...filter(query), status: query.status ?? 'PENDING' }
      const [items, total] = await db.$transaction(
        [
          db.course.findMany({
            where,
            orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            select: managedSelect,
          }),
          db.course.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return { items: items.map(managedDto), pagination: pagination(query, total) }
    },
    moderate(
      identity: AuthIdentity,
      id: string,
      target: 'PUBLISHED' | 'REJECTED',
      reason: string,
      expectedUpdatedAt: string,
    ) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, ['ADMIN'])
        const row = await lockCourse(tx, id)
        if (row.updatedAt.toISOString() !== expectedUpdatedAt)
          throw conflict('Course changed after this review was opened. Reload before deciding.')
        if (!canTransition(row.status, target, true) || row.status !== 'PENDING')
          throw conflict('Only pending courses can be reviewed.')
        if (
          target === 'PUBLISHED' &&
          !(await tx.lesson.count({ where: { chapter: { courseId: id } } }))
        )
          throw conflict('Course has no lessons.')
        const updated = await tx.course.update({
          where: { id },
          data: {
            status: target,
            moderationReason: reason,
            updatedAt: nextCourseRevision(row.updatedAt),
          },
          select: managedSelect,
        })
        await recordLifecycle(tx, identity, row, target, reason)
        return managedDto(updated)
      })
    },
    archiveAdmin(identity: AuthIdentity, id: string, reason: string) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, ['ADMIN'])
        const row = await lockCourse(tx, id)
        if (!canTransition(row.status, 'ARCHIVED', true))
          throw conflict('This course cannot be archived from its current state.')
        const updated = await tx.course.update({
          where: { id },
          data: { status: 'ARCHIVED', updatedAt: nextCourseRevision(row.updatedAt) },
          select: managedSelect,
        })
        await recordLifecycle(tx, identity, row, 'ARCHIVED', reason)
        return managedDto(updated)
      })
    },
    restoreAdmin(identity: AuthIdentity, id: string, reason: string) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, ['ADMIN'])
        const row = await lockCourse(tx, id)
        if (row.status !== 'ARCHIVED') throw conflict('Only archived courses can be restored.')
        const updated = await tx.course.update({
          where: { id },
          data: {
            status: 'DRAFT',
            moderationReason: null,
            updatedAt: nextCourseRevision(row.updatedAt),
          },
          select: managedSelect,
        })
        await recordLifecycle(tx, identity, row, 'DRAFT', reason)
        return managedDto(updated)
      })
    },
    async analytics() {
      const rows = await db.course.groupBy({ by: ['status'], _count: { _all: true } })
      const counts: Record<'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED' | 'ARCHIVED', number> = {
        DRAFT: 0,
        PENDING: 0,
        PUBLISHED: 0,
        REJECTED: 0,
        ARCHIVED: 0,
      }
      for (const row of rows) counts[row.status] = row._count._all
      return {
        total: Object.values(counts).reduce((sum, count) => sum + count, 0),
        draft: counts.DRAFT,
        pending: counts.PENDING,
        published: counts.PUBLISHED,
        rejected: counts.REJECTED,
        archived: counts.ARCHIVED,
      }
    },
    async audit(query: PageQuery & { courseId?: string | undefined }) {
      return db.$transaction(
        async (tx) => {
          const where = query.courseId ? { courseId: query.courseId } : {}
          const [items, total] = await Promise.all([
            tx.courseModerationLog.findMany({
              where,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              skip: (query.page - 1) * query.limit,
              take: query.limit,
            }),
            tx.courseModerationLog.count({ where }),
          ])
          const actorIds = [...new Set(items.map((item) => item.actorId))]
          const actors = actorIds.length
            ? await tx.user.findMany({
                where: { id: { in: actorIds } },
                select: { id: true, displayName: true },
              })
            : []
          const names = new Map(actors.map((actor) => [actor.id, actor.displayName]))
          return {
            items: items.map((item) => ({
              ...item,
              actorDisplayName: names.get(item.actorId) ?? null,
            })),
            pagination: pagination(query, total),
          }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
  }
}
