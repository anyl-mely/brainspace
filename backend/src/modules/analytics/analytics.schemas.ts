import { z } from 'zod'

const count = z.int().nonnegative()
const percent = z.number().min(0).max(100)
const stamp = z.iso.datetime({ precision: 3 })
const event = {
  id: z.uuid(),
  occurredAt: stamp,
  title: z.string().trim().min(1).max(150),
}
export const activityItem = z.discriminatedUnion('type', [
  z.strictObject({ ...event, type: z.literal('PATH_CREATED') }),
  z.strictObject({ ...event, type: z.literal('COURSE_ENROLLED'), courseId: z.uuid() }),
  z.strictObject({
    ...event,
    type: z.literal('LESSON_COMPLETED'),
    courseId: z.uuid(),
    lessonId: z.uuid(),
  }),
  z.strictObject({ ...event, type: z.literal('QUIZ_SUBMITTED') }),
  z.strictObject({ ...event, type: z.literal('FLASHCARD_REVIEWED'), deckId: z.uuid() }),
])
export type ActivityItem = z.output<typeof activityItem>
export const activityLimit = 20
const day = 86400000
export const activityFrom = (asOf: Date, days: 7 | 30) => new Date(asOf.getTime() - days * day)
export const overviewSchema = z
  .strictObject({
    asOf: stamp,
    days: z.union([z.literal(7), z.literal(30)]),
    activityFrom: stamp,
    learningPaths: z
      .strictObject({
        totalPaths: count,
        completedPaths: count,
        totalItems: count,
        completedItems: count,
        progressPercent: percent,
      })
      .refine(
        (p) =>
          p.completedPaths <= p.totalPaths &&
          p.completedPaths <= p.completedItems &&
          p.completedItems <= p.totalItems &&
          (p.totalPaths > 0 || p.totalItems === 0) &&
          p.progressPercent === (p.totalItems ? (p.completedItems / p.totalItems) * 100 : 0),
      ),
    courses: z
      .strictObject({
        totalEnrollments: count,
        accessibleEnrollments: count,
        unavailableEnrollments: count,
        totalLessons: count,
        completedLessons: count,
        progressPercent: percent,
      })
      .refine(
        (c) =>
          c.accessibleEnrollments + c.unavailableEnrollments === c.totalEnrollments &&
          c.completedLessons <= c.totalLessons &&
          (c.accessibleEnrollments > 0 || c.totalLessons === 0) &&
          (c.completedLessons === 0
            ? c.progressPercent === 0
            : c.completedLessons === c.totalLessons
              ? c.progressPercent === 100
              : c.progressPercent ===
                Math.min(99, Math.max(1, Math.round((c.completedLessons / c.totalLessons) * 100)))),
      ),
    quizzes: z
      .strictObject({
        submittedAttempts: count,
        totalQuestions: count,
        answeredQuestions: count,
        correctAnswers: count,
        unansweredQuestions: count,
        accuracyPercent: percent.nullable(),
      })
      .refine(
        (q) =>
          q.submittedAttempts <= q.totalQuestions &&
          q.totalQuestions <= 20 * q.submittedAttempts &&
          q.correctAnswers <= q.answeredQuestions &&
          q.answeredQuestions + q.unansweredQuestions === q.totalQuestions &&
          q.accuracyPercent ===
            (q.answeredQuestions ? (q.correctAnswers / q.answeredQuestions) * 100 : null),
      ),
    flashcards: z
      .strictObject({ totalCards: count, dueCards: count })
      .refine((f) => f.dueCards <= f.totalCards),
    studyTime: z.strictObject({ status: z.literal('UNAVAILABLE'), activeSeconds: z.null() }),
    activity: z.strictObject({
      items: z.array(activityItem).max(activityLimit),
      hasMore: z.boolean(),
    }),
  })
  .refine(
    (o) =>
      Date.parse(o.activityFrom) === Date.parse(o.asOf) - o.days * day &&
      (!o.activity.hasMore || o.activity.items.length === activityLimit) &&
      o.activity.items.every((item, i, items) => {
        const previous = items[i - 1]
        return (
          item.occurredAt >= o.activityFrom &&
          item.occurredAt <= o.asOf &&
          (!previous ||
            previous.occurredAt > item.occurredAt ||
            (previous.occurredAt === item.occurredAt &&
              (previous.type < item.type ||
                (previous.type === item.type && previous.id > item.id))))
        )
      }),
  )
export type Overview = z.output<typeof overviewSchema>
export const overviewQuery = z.strictObject({
  days: z
    .enum(['7', '30'])
    .default('7')
    .transform((v): 7 | 30 => (v === '7' ? 7 : 30)),
})
