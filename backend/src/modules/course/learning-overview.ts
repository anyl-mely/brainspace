import type { CourseStatus, Prisma } from '../../generated/prisma/client.js'
import { percentage } from './course-content.service.js'
import { canLearnCourse } from './course.service.js'

type EnrollmentRow = {
  asOf: Date
  enrollmentId: string
  enrolledAt: Date
  id: string
  title: string
  status: CourseStatus
  total: number
  completed: number
  lastCompletedAt: Date | null
}

type Completion = {
  courseId: string
  courseTitle: string
  lessonId: string
  lessonTitle: string
  at: Date
}

const recentLimit = 5

// Keep the working set to one row per enrollment, including courses without lessons.
// Both joins matter: a progress row must refer to this enrollment AND its curriculum.
export async function readLearningOverview(tx: Prisma.TransactionClient, userId: string) {
  const rows = await tx.$queryRaw<EnrollmentRow[]>`
    SELECT CURRENT_TIMESTAMP(3) AS "asOf", e.id AS "enrollmentId", e.enrolled_at AS "enrolledAt",
           c.id, c.title, c.status::text AS status,
           COUNT(l.id)::int AS total, COUNT(p.id)::int AS completed,
           MAX(p.completed_at) AS "lastCompletedAt"
    FROM enrollments e
    JOIN courses c ON c.id = e.course_id
    LEFT JOIN chapters ch ON ch.course_id = c.id
    LEFT JOIN lessons l ON l.chapter_id = ch.id
    LEFT JOIN lesson_progress p ON p.enrollment_id = e.id AND p.lesson_id = l.id
    WHERE e.user_id = ${userId}::uuid
    GROUP BY e.id, c.id
    ORDER BY e.enrolled_at DESC, e.id DESC`
  const asOf = rows[0]?.asOf ?? new Date()
  const enrollments = await Promise.all(
    rows.map(async (row) => ({ ...row, available: await canLearnCourse(tx, row) })),
  )
  const accessible = enrollments.filter((row) => row.available)
  const active = accessible
    .filter((row) => row.completed > 0 && row.completed < row.total)
    .sort((a, b) => Number(b.lastCompletedAt) - Number(a.lastCompletedAt))
  const unstarted = accessible.filter((row) => row.total > 0 && row.completed === 0)
  const finished = accessible.filter((row) => row.total > 0 && row.completed === row.total)
  const remaining = enrollments.filter((row) => !row.available || row.total === 0)
  const target = active[0] ?? unstarted[0]
  const lesson = target
    ? await tx.lesson.findFirst({
        where: {
          chapter: { courseId: target.id },
          progress: { none: { enrollmentId: target.enrollmentId } },
        },
        orderBy: [{ chapter: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
        select: { id: true, title: true, chapter: { select: { title: true } } },
      })
    : null

  const ids = accessible.map((row) => row.enrollmentId)
  const completions = ids.length
    ? await tx.$queryRaw<Completion[]>`
        SELECT c.id AS "courseId", c.title AS "courseTitle", l.id AS "lessonId",
               l.title AS "lessonTitle", p.completed_at AS at
        FROM lesson_progress p
        JOIN enrollments e ON e.id = p.enrollment_id
        JOIN courses c ON c.id = e.course_id
        JOIN lessons l ON l.id = p.lesson_id
        JOIN chapters ch ON ch.id = l.chapter_id AND ch.course_id = c.id
        WHERE e.user_id = ${userId}::uuid AND e.id = ANY(${ids}::uuid[])
          AND p.completed_at <= ${asOf}
        ORDER BY p.completed_at DESC, p.id DESC
        LIMIT ${recentLimit}`
    : []
  const registrations = accessible
    .filter((row) => row.enrolledAt <= asOf)
    .slice(0, recentLimit)
    .map((row) => ({
      courseId: row.id,
      courseTitle: row.title,
      lessonId: null,
      lessonTitle: null,
      at: row.enrolledAt,
    }))

  return {
    asOf,
    stats: {
      enrolled: rows.length,
      unavailable: rows.length - accessible.length,
      inProgress: active.length,
      completedCourses: finished.length,
      completedLessons: accessible.reduce((sum, row) => sum + row.completed, 0),
    },
    courses: [...active, ...unstarted, ...finished, ...remaining].slice(0, 3).map((row) => ({
      id: row.id,
      title: row.title,
      progress: row.available
        ? {
            completed: row.completed,
            total: row.total,
            percent: percentage(row.completed, row.total),
          }
        : null,
    })),
    nextLesson:
      target && lesson
        ? {
            courseId: target.id,
            courseTitle: target.title,
            chapterTitle: lesson.chapter.title,
            id: lesson.id,
            title: lesson.title,
          }
        : null,
    activity: [...completions, ...registrations]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, recentLimit),
  }
}
