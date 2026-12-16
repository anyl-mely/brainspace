import { it, expect } from 'vitest'
import {
  overviewQuery,
  activityFrom,
  overviewSchema,
} from '../src/modules/analytics/analytics.schemas.js'
import { progressMetrics } from '../src/modules/analytics/analytics.service.js'
const counts = {
  totalPaths: 1,
  completedPaths: 0,
  totalItems: 3,
  completedItems: 1,
  totalEnrollments: 3,
  accessibleEnrollments: 2,
  totalLessons: 1000,
  completedLessons: 1,
  totalCards: 5,
  dueCards: 2,
}
it('defaults to seven whole UTC days and accepts only the two query strings', () => {
  expect(overviewQuery.parse({})).toEqual({ days: 7 })
  expect(overviewQuery.parse({ days: '30' })).toEqual({ days: 30 })
  for (const days of ['7.0', '+7', 7, '30 ', ['30'], null])
    expect(overviewQuery.safeParse({ days }).success).toBe(false)
  expect(activityFrom(new Date('2024-03-01T23:45:00.001Z'), 7).toISOString()).toBe(
    '2024-02-23T23:45:00.001Z',
  )
})
it('reuses course rounding while retaining raw path progress', () => {
  const data = progressMetrics(counts)
  expect(data.learningPaths.progressPercent).toBe((1 / 3) * 100)
  expect(data.courses).toMatchObject({ unavailableEnrollments: 1, progressPercent: 1 })
  expect(progressMetrics({ ...counts, completedLessons: 999 }).courses.progressPercent).toBe(99)
  expect(progressMetrics({ ...counts, completedLessons: 1000 }).courses.progressPercent).toBe(100)
})
it('validates count, time, privacy and accuracy invariants', () => {
  const valid = {
    days: 7,
    activityFrom: '2030-01-01T00:00:00.000Z',
    asOf: '2030-01-08T00:00:00.000Z',
    ...progressMetrics(counts),
    quizzes: {
      submittedAttempts: 1,
      answeredQuestions: 1,
      totalQuestions: 2,
      correctAnswers: 0,
      accuracyPercent: 0,
      unansweredQuestions: 1,
    },
    studyTime: { status: 'UNAVAILABLE', activeSeconds: null },
    activity: { items: [], hasMore: false },
  }
  expect(overviewSchema.parse(valid)).toEqual(valid)
  for (const diff of [
    { days: 30 },
    { ownerId: 'x' },
    { studyTime: { status: 'UNAVAILABLE', activeSeconds: 0 } },
    { activity: { items: [], hasMore: true } },
    { quizzes: { ...valid.quizzes, accuracyPercent: null } },
    { courses: { ...valid.courses, unavailableEnrollments: 4 } },
    { flashcards: { dueCards: 3, totalCards: 1 } },
  ])
    expect(overviewSchema.safeParse({ ...valid, ...diff }).success).toBe(false)
})
