import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { recommendationsSchema } from '../src/modules/analytics/recommendations.schemas.js'
import { recommendationSql } from '../src/modules/analytics/recommendations.service.js'
import { classifyTopic } from '../src/modules/analytics/topics.schemas.js'

const weak = {
  topicId: randomUUID(),
  label: 'HTTP',
  answeredCount: 5,
  correctCount: 2,
  accuracy: 40,
  classification: 'REINFORCE',
  targets: [],
}
const data = {
  asOf: new Date(0).toISOString(),
  dueCards: 3,
  weakTopicCount: 1,
  hasMoreWeakTopics: false,
  weakTopics: [weak],
}
it.each([
  [0, 0],
  [0, 2],
  [0, 4],
  [0, 5],
  [2, 5],
  [59999, 100000],
  [3, 5],
  [4, 5],
])('T21 BE-03 agrees with #35 for %i / %i', (c, a) => {
  const row = { ...weak, correctCount: c, answeredCount: a, accuracy: a ? (c / a) * 100 : null }
  expect(recommendationsSchema.safeParse({ ...data, weakTopics: [row] }).success).toBe(
    classifyTopic(c, a) === 'REINFORCE',
  )
})
it('T21 BE-04 validates order, uniqueness, bounds and counts', () => {
  const other = { ...weak, topicId: randomUUID(), answeredCount: 10, correctCount: 4 }
  expect(
    recommendationsSchema.parse({ ...data, weakTopicCount: 2, weakTopics: [other, weak] })
      .weakTopics,
  ).toHaveLength(2)
  for (const diff of [
    { dueCards: 2 ** 54 },
    { dueCards: -1 },
    { weakTopicCount: 2 },
    { hasMoreWeakTopics: true },
    { asOf: 'bad' },
    { ownerId: randomUUID() },
    { weakTopicCount: 2, weakTopics: [weak, other] },
    { weakTopicCount: 2, weakTopics: [weak, weak] },
    { weakTopics: [{ ...weak, accuracy: 39 }] },
    { weakTopics: [{ ...weak, answeredCount: 5.5 }] },
  ])
    expect(recommendationsSchema.safeParse({ ...data, ...diff }).success).toBe(false)
})
it('T21 BE-06/07 allows one typed practice, deck and document only', () => {
  const quiz = { type: 'QUIZ', title: 'Q', quizId: randomUUID() }
  const result = { type: 'QUIZ_RESULT', title: 'R', attemptId: randomUUID() }
  const doc = { type: 'DOCUMENT', title: 'D', documentId: randomUUID() }
  const deck = { type: 'FLASHCARD_DECK', title: 'F', deckId: randomUUID() }
  const valid = (targets: unknown[]) =>
    recommendationsSchema.safeParse({ ...data, weakTopics: [{ ...weak, targets }] }).success
  expect(valid([result, deck, doc])).toBe(true)
  expect(valid([quiz, doc])).toBe(true)
  for (const rows of [
    [quiz, result],
    [doc, doc],
    [doc, deck],
    [{ ...deck, deckId: 'bad' }],
    [{ ...doc, url: 'external' }],
    [{ ...quiz, correctIndex: 0 }],
    [{ ...result, title: ' ' }],
    [{ ...doc, objectKey: 'raw' }],
  ])
    expect(valid(rows)).toBe(false)
})
it('T21 BE-11 binds owner and clock and ranks before joining targets', () => {
  const owner = randomUUID(),
    now = new Date()
  const sql = recommendationSql(owner, now)
  expect(sql.text).not.toContain(owner)
  expect(sql.values).toContain(owner)
  expect(sql.values).toContain(now)
  expect(sql.text.indexOf('selected AS')).toBeLessThan(sql.text.indexOf('decks_by_topic AS'))
})
