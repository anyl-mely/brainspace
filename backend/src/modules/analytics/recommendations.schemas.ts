import { z } from 'zod'
import { topicItem } from './topics.schemas.js'

export const recommendationQuery = z.strictObject({})
export const recommendationLimit = 5
const title = z.string().trim().min(1).max(150)
const target = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('QUIZ_RESULT'), attemptId: z.uuid(), title }),
  z.strictObject({ type: z.literal('QUIZ'), quizId: z.uuid(), title }),
  z.strictObject({ type: z.literal('FLASHCARD_DECK'), deckId: z.uuid(), title }),
  z.strictObject({ type: z.literal('DOCUMENT'), documentId: z.uuid(), title }),
])
const priority = { QUIZ_RESULT: 0, QUIZ: 0, FLASHCARD_DECK: 1, DOCUMENT: 2 }
const weakTopic = topicItem.safeExtend({
  classification: z.literal('REINFORCE'),
  targets: z
    .array(target)
    .max(3)
    .refine((rows) =>
      rows.every((t, i) => i === 0 || priority[t.type] > priority[rows[i - 1]!.type]),
    ),
})
export const recommendationsSchema = z
  .strictObject({
    asOf: z.iso.datetime({ precision: 3 }),
    dueCards: z.int().nonnegative(),
    weakTopicCount: z.int().nonnegative(),
    hasMoreWeakTopics: z.boolean(),
    weakTopics: z.array(weakTopic).max(recommendationLimit),
  })
  .refine(
    ({ weakTopicCount: total, hasMoreWeakTopics, weakTopics: rows }) =>
      rows.length === Math.min(total, recommendationLimit) &&
      total > recommendationLimit === hasMoreWeakTopics &&
      new Set(rows.map((t) => t.topicId.toLowerCase())).size === rows.length &&
      rows.every((t, i) => {
        const prev = rows[i - 1]
        if (!prev) return true
        const diff =
          BigInt(prev.correctCount) * BigInt(t.answeredCount) -
          BigInt(t.correctCount) * BigInt(prev.answeredCount)
        return diff < 0n || (diff === 0n && prev.answeredCount >= t.answeredCount)
      }),
  )
export type Recommendations = z.output<typeof recommendationsSchema>
