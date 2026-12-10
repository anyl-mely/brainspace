import { describe, expect, it } from 'vitest'
import {
  chapterSchema,
  lessonSchema,
  lessonPatchSchema,
  moderationSchema,
  progressSchema,
  reorderSchema,
} from '../src/modules/course/course.schemas.js'
import {
  canLearn,
  canTransition,
  percentage,
  validateOrder,
} from '../src/modules/course/course-content.service.js'
const a = '10000000-0000-4000-8000-000000000001'
const b = '10000000-0000-4000-8000-000000000002'
const statuses = ['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'] as const
const instructorTransitions = [
  'DRAFT:PENDING',
  'REJECTED:DRAFT',
  'PUBLISHED:DRAFT',
  'PUBLISHED:ARCHIVED',
  'ARCHIVED:DRAFT',
]
const adminTransitions = [
  'PENDING:PUBLISHED',
  'PENDING:REJECTED',
  'PENDING:ARCHIVED',
  'PUBLISHED:ARCHIVED',
  'ARCHIVED:DRAFT',
]
describe('Course content and learning policy', () => {
  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to] as const)))(
    'validates state transitions %s -> %s',
    (from, to) => {
      expect(canTransition(from, to, false)).toBe(instructorTransitions.includes(`${from}:${to}`))
      expect(canTransition(from, to, true)).toBe(adminTransitions.includes(`${from}:${to}`))
    },
  )
  it.each(statuses)('checks learner access in %s', (status) =>
    expect(canLearn(status)).toBe(['PUBLISHED', 'ARCHIVED'].includes(status)),
  )
  it.each([
    [0, 0, 0],
    [0, 2, 0],
    [1, 2, 50],
    [2, 3, 67],
    [3, 3, 100],
  ])('computes progress %s/%s', (completed, total, expected) =>
    expect(percentage(completed!, total!)).toBe(expected),
  )
  it('requires a full sibling permutation', () => {
    expect(() => validateOrder([a, b], [b, a])).not.toThrow()
    expect(() => validateOrder([a, b], [a, a])).toThrow()
    expect(() => validateOrder([a, b], [a])).toThrow()
    expect(() => validateOrder([a, b], [a, 'other'])).toThrow()
    expect(reorderSchema.safeParse({ orderedIds: [a, a] }).success).toBe(false)
  })
  it.each([
    'javascript:alert(1)',
    'data:text/html,hello',
    'http://example.test',
    'https://user:pw@example.test',
    'not-url',
  ])('rejects unsafe video input %s', (videoUrl) =>
    expect(lessonSchema.safeParse({ title: 'Title', videoUrl }).success).toBe(false),
  )
  it('rejects mass assignment and invalid moderation/progress bodies', () => {
    expect(chapterSchema.safeParse({ title: 'a', courseId: a }).success).toBe(false)
    expect(lessonSchema.safeParse({ title: 'a', attachmentKey: 'x' }).success).toBe(false)
    expect(lessonPatchSchema.safeParse({}).success).toBe(false)
    const revision = { expectedUpdatedAt: '2026-12-10T00:00:00.000Z' }
    expect(
      moderationSchema.safeParse({ status: 'PUBLISHED', reason: ' ', ...revision }).success,
    ).toBe(false)
    expect(moderationSchema.safeParse({ status: 'DRAFT', reason: 'a', ...revision }).success).toBe(
      false,
    )
    expect(moderationSchema.safeParse({ status: 'PUBLISHED', reason: 'a' }).success).toBe(false)
    expect(
      moderationSchema.safeParse({ status: 'PUBLISHED', reason: 'a', expectedUpdatedAt: 'invalid' })
        .success,
    ).toBe(false)
    expect(
      moderationSchema.safeParse({ status: 'PUBLISHED', reason: 'a', ...revision }).success,
    ).toBe(true)
    expect(progressSchema.safeParse({ completed: 'true' }).success).toBe(false)
    expect(progressSchema.safeParse({ completed: true, enrollmentId: a }).success).toBe(false)
    expect(
      lessonSchema.safeParse({
        title: 'a',
        markdown: 'text',
        videoUrl: 'https://example.test/video',
      }).success,
    ).toBe(true)
  })
})
