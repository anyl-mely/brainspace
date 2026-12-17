import { z } from 'zod'
import { tagQuery } from '../library/library.schemas.js'

export const topicQuery = tagQuery.pick({ page: true, limit: true }).extend({
  days: z
    .enum(['7', '30'])
    .transform((d): 7 | 30 => (d === '7' ? 7 : 30))
    .optional(),
})
export type TopicQuery = z.output<typeof topicQuery>

export const minimumSamples = 5
export const reinforceThreshold = { numerator: 3, denominator: 5 } as const
export function classifyTopic(correct: number, answered: number) {
  if (answered < minimumSamples) return 'INSUFFICIENT_DATA'
  // Compare exact fifths before converting to a display percentage.
  const scaled = BigInt(correct) * BigInt(reinforceThreshold.denominator)
  if (scaled < BigInt(answered) * BigInt(reinforceThreshold.numerator)) return 'REINFORCE'
  if (scaled < BigInt(answered) * 4n) return 'PRACTICE_MORE'
  return 'GOOD'
}

const count = z.int().nonnegative()
const timestamp = z.iso.datetime({ precision: 3 })
export const topicItem = z
  .strictObject({
    topicId: z.uuid(),
    label: z.string().trim().min(1).max(150),
    correctCount: count,
    answeredCount: count,
    accuracy: z.number().min(0).max(100).nullable(),
    classification: z.enum(['INSUFFICIENT_DATA', 'REINFORCE', 'PRACTICE_MORE', 'GOOD']),
  })
  .refine(
    ({ correctCount: c, answeredCount: a, accuracy, classification }) =>
      c <= a && accuracy === (a ? (c / a) * 100 : null) && classification === classifyTopic(c, a),
  )

export const topicStatsSchema = z
  .strictObject({
    asOf: timestamp,
    days: z.union([z.literal(7), z.literal(30)]).nullable(),
    from: timestamp.nullable(),
    items: z.array(topicItem).max(100),
    pagination: z.strictObject({
      page: z.int().min(1).max(100000),
      limit: z.int().min(1).max(100),
      total: count,
    }),
  })
  .refine(
    ({ asOf, days, from, items, pagination: { page, limit, total } }) =>
      (days === null
        ? from === null
        : from !== null && Date.parse(asOf) - Date.parse(from) === days * 86400000) &&
      new Set(items.map((i) => i.topicId.toLowerCase())).size === items.length &&
      items.length === Math.min(limit, Math.max(0, total - (page - 1) * limit)),
  )
export type TopicStats = z.output<typeof topicStatsSchema>
