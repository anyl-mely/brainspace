import type { Database } from '../../database/client.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import type { PageQuery } from './course.schemas.js'
import { canLearnCourse, conflict, notFound, requireRole, serialWrite } from './course.service.js'
import { lockCourse, percentage } from './course-content.service.js'
import { readLearningOverview } from './learning-overview.js'
const roles = ['STUDENT', 'INSTRUCTOR'] as const
export function createCourseEnrollmentService(db: Database) {
  return {
    overview(identity: AuthIdentity) {
      return db.$transaction((tx) => readLearningOverview(tx, identity.id), {
        isolationLevel: 'RepeatableRead',
      })
    },
    async membership(identity: AuthIdentity, courseId: string) {
      return db.enrollment.findUnique({
        where: { userId_courseId: { userId: identity.id, courseId } },
        select: { id: true, courseId: true, enrolledAt: true },
      })
    },
    enroll(identity: AuthIdentity, id: string) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, roles)
        const course = await lockCourse(tx, id)
        if (course.instructorId === identity.id)
          throw conflict('Instructor cannot enroll in their own course.')
        const existing = await tx.enrollment.findUnique({
          where: { userId_courseId: { userId: identity.id, courseId: id } },
        })
        if (existing) return { id: existing.id, courseId: id, enrolledAt: existing.enrolledAt }
        if (course.status !== 'PUBLISHED') throw notFound()
        const row = await tx.enrollment.create({ data: { userId: identity.id, courseId: id } })
        return { id: row.id, courseId: id, enrolledAt: row.enrolledAt }
      })
    },
    async list(identity: AuthIdentity, query: PageQuery) {
      return db.$transaction(
        async (tx) => {
          const where = { userId: identity.id }
          const total = await tx.enrollment.count({ where })
          const rows = await tx.enrollment.findMany({
            where,
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            orderBy: [{ enrolledAt: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              enrolledAt: true,
              course: {
                select: {
                  id: true,
                  title: true,
                  status: true,
                  instructor: { select: { displayName: true } },
                },
              },
            },
          })
          const items = await Promise.all(
            rows.map(async (row) => {
              const lessonCount = await tx.lesson.count({
                where: { chapter: { courseId: row.course.id } },
              })
              const completed = await tx.lessonProgress.count({
                where: { enrollmentId: row.id, lesson: { chapter: { courseId: row.course.id } } },
              })
              return {
                ...row,
                total: lessonCount,
                completed,
                progress: percentage(completed, lessonCount),
                available: await canLearnCourse(tx, row.course),
              }
            }),
          )
          return { items, pagination: { page: query.page, limit: query.limit, total } }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    progress(identity: AuthIdentity, lessonId: string, completed: boolean) {
      return serialWrite(db, async (tx) => {
        await requireRole(tx, identity, roles)
        const lesson = await tx.lesson.findUnique({
          where: { id: lessonId },
          select: { chapter: { select: { courseId: true } } },
        })
        if (!lesson) throw notFound()
        const id = lesson.chapter.courseId
        const course = await lockCourse(tx, id)
        if (!(await canLearnCourse(tx, course))) throw notFound()
        const enrollment = await tx.enrollment.findUnique({
          where: { userId_courseId: { userId: identity.id, courseId: id } },
        })
        if (!enrollment) throw notFound()
        if (completed)
          await tx.lessonProgress.upsert({
            where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId } },
            create: { enrollmentId: enrollment.id, lessonId },
            update: {},
          })
        else
          await tx.lessonProgress.deleteMany({ where: { enrollmentId: enrollment.id, lessonId } })
        const total = await tx.lesson.count({ where: { chapter: { courseId: id } } })
        const count = await tx.lessonProgress.count({
          where: { enrollmentId: enrollment.id, lesson: { chapter: { courseId: id } } },
        })
        return { completed, total, completedCount: count, progress: percentage(count, total) }
      })
    },
    async students(identity: AuthIdentity, courseId: string, query: PageQuery) {
      return db.$transaction(
        async (tx) => {
          if (
            !(await tx.course.findFirst({
              where: { id: courseId, instructorId: identity.id },
              select: { id: true },
            }))
          )
            throw notFound()
          const total = await tx.enrollment.count({ where: { courseId } })
          const lessonCount = await tx.lesson.count({ where: { chapter: { courseId } } })
          const rows = await tx.enrollment.findMany({
            where: { courseId },
            skip: (query.page - 1) * query.limit,
            take: query.limit,
            orderBy: [{ enrolledAt: 'desc' }, { id: 'desc' }],
            select: {
              id: true,
              enrolledAt: true,
              user: { select: { id: true, displayName: true } },
            },
          })
          const items = await Promise.all(
            rows.map(async (row) => {
              const completed = await tx.lessonProgress.count({
                where: { enrollmentId: row.id, lesson: { chapter: { courseId } } },
              })
              return {
                ...row,
                completed,
                total: lessonCount,
                progress: percentage(completed, lessonCount),
              }
            }),
          )
          return { items, pagination: { page: query.page, limit: query.limit, total } }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
  }
}
