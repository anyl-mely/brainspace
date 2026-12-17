import { Prisma } from '../../generated/prisma/client.js'
import type { Database } from '../../database/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { percentage } from '../course/course-content.service.js'
import { lockIndexSession, roles, write } from '../library/library-db.js'
import {
  activityFrom,
  activityLimit,
  overviewSchema,
  type ActivityItem,
} from './analytics.schemas.js'
import { readQuizTotals } from './quiz-totals.js'

// Set-based equivalent of canLearnCourse. A tie at the latest transition
// cannot be disambiguated by UUID. A legacy archive may have no event.
function enrollments(userId: string) {
  return Prisma.sql`enrolled AS (
 SELECT e.id,e.enrolled_at,c.id AS course_id,c.title,
  c.status='PUBLISHED' OR (c.status='ARCHIVED' AND
    (last_event.created_at IS NULL OR
     (last_event.created_at IS DISTINCT FROM last_event.previous_at AND
      (last_event.after_status='PUBLISHED' OR (last_event.after_status='ARCHIVED' AND last_event.before_status='PUBLISHED'))))) AS available
 FROM enrollments e JOIN courses c ON c.id=e.course_id
 LEFT JOIN LATERAL (
   SELECT *,lead(created_at) OVER (ORDER BY created_at DESC,id DESC) AS previous_at
   FROM (SELECT created_at,id,before_status,after_status FROM course_moderation_logs
     WHERE course_id=c.id AND c.status='ARCHIVED' ORDER BY created_at DESC,id DESC LIMIT 2) events
   ORDER BY created_at DESC,id DESC LIMIT 1
 ) last_event ON true
 WHERE e.user_id=${userId}::uuid
 )`
}
export function cards(userId: string) {
  return Prisma.sql`cards AS (
  SELECT f.id,f.due_at,d.id AS deck_id,d.title FROM flashcards f
  JOIN flashcard_decks d ON d.id=f.deck_id AND d.owner_id=${userId}::uuid
  JOIN topics t ON t.id=f.topic_id AND t.owner_id=${userId}::uuid
 )`
}

type Progress = {
  totalPaths: number
  completedPaths: number
  totalItems: number
  completedItems: number
  totalEnrollments: number
  accessibleEnrollments: number
  totalLessons: number
  completedLessons: number
  totalCards: number
  dueCards: number
}
export function progressSql(userId: string, asOf: Date) {
  return Prisma.sql`
 WITH ${enrollments(userId)}, ${cards(userId)}, paths AS (
   SELECT p.id, count(t.id) AS total, count(t.id) FILTER(WHERE i.status='COMPLETED') AS completed
   FROM learning_paths p LEFT JOIN learning_path_items i ON i.path_id=p.id
   LEFT JOIN topics t ON t.id=i.topic_id AND t.owner_id=p.owner_id
   WHERE p.owner_id=${userId}::uuid GROUP BY p.id
 )
 SELECT * FROM (
   SELECT count(*)::int AS "totalPaths",count(*) FILTER(WHERE total>0 AND completed=total)::int AS "completedPaths",
    coalesce(sum(total),0)::int AS "totalItems",coalesce(sum(completed),0)::int AS "completedItems" FROM paths
 ) p CROSS JOIN (
   SELECT count(*)::int AS "totalEnrollments",count(*) FILTER(WHERE available)::int AS "accessibleEnrollments" FROM enrolled
 ) e CROSS JOIN (
   SELECT count(*)::int AS "totalLessons",count(lp.id)::int AS "completedLessons"
   FROM enrolled e JOIN chapters ch ON ch.course_id=e.course_id
   JOIN lessons l ON l.chapter_id=ch.id
   LEFT JOIN lesson_progress lp ON lp.enrollment_id=e.id AND lp.lesson_id=l.id WHERE e.available
 ) l CROSS JOIN (
   SELECT count(*)::int AS "totalCards",count(*) FILTER(WHERE due_at<=${asOf})::int AS "dueCards" FROM cards
 ) f`
}

export function activitySql(userId: string, from: Date, asOf: Date) {
  return Prisma.sql`
 WITH ${enrollments(userId)}, ${cards(userId)}, feed(type,id,at,title,target,lesson) AS (
   SELECT 'PATH_CREATED',id,created_at,title,NULL::uuid,NULL::uuid FROM learning_paths WHERE owner_id=${userId}::uuid
   UNION ALL
   SELECT 'COURSE_ENROLLED',id,enrolled_at,title,course_id,NULL FROM enrolled WHERE available
   UNION ALL
   SELECT 'LESSON_COMPLETED',p.id,p.completed_at,l.title,e.course_id,l.id
   FROM enrolled e JOIN lesson_progress p ON p.enrollment_id=e.id
   JOIN lessons l ON l.id=p.lesson_id JOIN chapters ch ON ch.id=l.chapter_id AND ch.course_id=e.course_id
   WHERE e.available
   UNION ALL
   SELECT 'QUIZ_SUBMITTED',id,submitted_at,snapshot_json->>'title',NULL,NULL
   FROM quiz_attempts WHERE user_id=${userId}::uuid AND status='SUBMITTED'
   UNION ALL
   SELECT 'FLASHCARD_REVIEWED',r.id,r.reviewed_at,f.title,f.deck_id,NULL
   FROM cards f JOIN flashcard_reviews r ON r.flashcard_id=f.id
 )
 SELECT * FROM feed WHERE at BETWEEN ${from} AND ${asOf}
 ORDER BY at DESC,type COLLATE "C" ASC,id DESC LIMIT ${activityLimit + 1}`
}
type EventRow = {
  type: ActivityItem['type']
  id: string
  at: Date
  title: string
  target: string | null
  lesson: string | null
}
function activity({ type, id, at, title, target, lesson }: EventRow) {
  const base = { type, id, occurredAt: at.toISOString(), title }
  switch (type) {
    case 'COURSE_ENROLLED':
      return { ...base, courseId: target }
    case 'LESSON_COMPLETED':
      return { ...base, courseId: target, lessonId: lesson }
    case 'FLASHCARD_REVIEWED':
      return { ...base, deckId: target }
    default:
      return base
  }
}
export function progressMetrics(row: Progress) {
  const {
    totalPaths,
    completedPaths,
    totalItems,
    completedItems,
    totalEnrollments,
    accessibleEnrollments,
    totalLessons,
    completedLessons,
    totalCards,
    dueCards,
  } = row
  return {
    learningPaths: {
      totalPaths,
      completedPaths,
      totalItems,
      completedItems,
      progressPercent: totalItems ? (completedItems / totalItems) * 100 : 0,
    },
    courses: {
      totalEnrollments,
      accessibleEnrollments,
      unavailableEnrollments: totalEnrollments - accessibleEnrollments,
      totalLessons,
      completedLessons,
      progressPercent: percentage(completedLessons, totalLessons),
    },
    flashcards: { totalCards, dueCards },
  }
}
export function readAnalytics(db: Database, actor: AuthIdentity, days: 7 | 30, now: () => number) {
  return write(
    db,
    actor,
    async (tx) => {
      await lockIndexSession(tx, actor)
      const asOf = new Date(now())
      const from = activityFrom(asOf, days)
      const [counts] = await tx.$queryRaw<Progress[]>(progressSql(actor.id, asOf))
      const quizzes = await readQuizTotals(tx, actor.id)
      const rows = await tx.$queryRaw<EventRow[]>(activitySql(actor.id, from, asOf))
      const data = overviewSchema.safeParse({
        days,
        asOf: asOf.toISOString(),
        activityFrom: from.toISOString(),
        ...progressMetrics(counts!),
        quizzes,
        studyTime: { status: 'UNAVAILABLE', activeSeconds: null },
        activity: {
          items: rows.slice(0, activityLimit).map(activity),
          hasMore: rows.length > activityLimit,
        },
      })
      await requireRole(tx, actor, roles)
      if (!data.success) throw new AppError(409, 'INVALID_ANALYTICS', 'Inconsistent learning data.')
      return data.data
    },
    'RepeatableRead',
  )
}
