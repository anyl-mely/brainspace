import { z } from 'zod'
import { normalizeLabel } from '../learning-path/learning-path.schemas.js'
import { idSchema, tagQuery } from '../library/library.schemas.js'

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[\0\p{Cs}]/u.test(s))
export const key = z.uuidv4().toLowerCase()
const revision = z.iso.datetime({ precision: 3 }).transform((v) => new Date(v))
const difficulty = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'])
export const normalized = (s: string) => normalizeLabel(s).toLowerCase()
export const topicLabel = text(150)
  .transform(normalizeLabel)
  .pipe(text(150))
  .refine((s) => s.toLowerCase().length <= 150)
export const content = {
  prompt: text(500),
  options: z
    .array(text(300))
    .length(4)
    .refine((a) => new Set(a.map(normalized)).size === 4),
  correctIndex: z.int().min(0).max(3),
  explanation: text(2000),
}
const fields = { ...content, topicLabel: topicLabel.optional(), topicId: idSchema.optional() }
const oneTopic = (q: { topicLabel?: string | undefined; topicId?: string | undefined }) =>
  !!q.topicLabel !== !!q.topicId
export const unique = (rows: { prompt: string }[]) =>
  new Set(rows.map((q) => normalized(q.prompt))).size === rows.length
export const metadata = { title: text(150), difficulty }
const common = {
  ...metadata,
  requestKey: key,
  questions: z.array(z.strictObject(fields).refine(oneTopic)).min(1).max(20).refine(unique),
}
export const createQuiz = z.discriminatedUnion('mode', [
  z.strictObject({ ...common, mode: z.literal('manual'), documentId: idSchema.optional() }),
  z.strictObject({
    ...common,
    mode: z.literal('ai'),
    documentId: idSchema,
    expectedUpdatedAt: revision,
    proof: z.string().regex(/^[a-f0-9]{64}$/),
  }),
])
export const editQuiz = z.strictObject({
  ...metadata,
  expectedUpdatedAt: revision,
  questions: z
    .array(z.strictObject({ ...fields, id: idSchema.optional() }).refine(oneTopic))
    .min(1)
    .max(20)
    .refine(unique)
    .refine((rows) => {
      const ids = rows.flatMap((q) => (q.id ? [q.id] : []))
      return new Set(ids).size === ids.length
    }),
})
export const listQuizzes = tagQuery
  .omit({ sort: true })
  .extend({ difficulty: difficulty.optional() })
export const generateDraft = z.strictObject({
  documentId: idSchema,
  expectedUpdatedAt: revision,
  count: z.int().min(1).max(20),
  difficulty,
  requestKey: key,
  confirmProviderTransfer: z.literal(true),
})

const suggested = z
  .strictObject({
    ...content,
    topicLabel: topicLabel.refine((s) => !z.uuid().safeParse(s).success),
    sourceId: z.string().max(4),
  })
  .refine((q) =>
    [q.prompt, ...q.options, q.explanation, q.topicLabel].every(
      (s) => !/(?:https?:|www\.|\bS\d+\b)/iu.test(s),
    ),
  )
export function batchSchema(count: number, ids: ReadonlySet<string>, seen: ReadonlySet<string>) {
  return z
    .strictObject({ questions: z.array(suggested).max(count) })
    .refine(
      ({ questions }) =>
        questions.length === count &&
        unique(questions) &&
        questions.every((q) => ids.has(q.sourceId) && !seen.has(normalized(q.prompt))),
    )
}
export type CreateQuiz = z.output<typeof createQuiz>
export type EditQuiz = z.output<typeof editQuiz>
export type GenerateDraft = z.output<typeof generateDraft>
export type ListQuizzes = z.output<typeof listQuizzes>
