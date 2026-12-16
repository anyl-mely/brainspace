import { z } from 'zod'
import { AppError } from '../../shared/app-error.js'
import { idSchema, tagQuery } from '../library/library.schemas.js'
import { content, key, metadata, topicLabel, unique } from './quiz.schemas.js'

export const historyQuery = tagQuery.pick({ page: true, limit: true })
export type HistoryQuery = z.output<typeof historyQuery>
export const startInput = z.strictObject({ requestKey: key })
const selectedIndex = content.correctIndex.nullable()
const distinct = (rows: { questionKey: string }[]) =>
  new Set(rows.map((q) => q.questionKey)).size === rows.length
export const submitInput = z.strictObject({
  answers: z
    .array(z.strictObject({ questionKey: idSchema, selectedIndex }))
    .max(20)
    .refine(distinct),
})
export type Submission = z.output<typeof submitInput>
const visible = {
  questionKey: idSchema,
  prompt: content.prompt,
  options: content.options,
  topic: z.strictObject({ id: idSchema, label: topicLabel }),
}
const full = { ...visible, correctIndex: content.correctIndex, explanation: content.explanation }
const questions = z.array(z.strictObject(full)).min(1).max(20).refine(distinct).refine(unique)
const frozen = z.strictObject({ version: z.literal(1), ...metadata, questions })
export type Snapshot = z.output<typeof frozen>
const base = { ...metadata, id: idSchema, quizId: idSchema.nullable(), createdAt: z.date() }
const count = z.int().min(1).max(20)
export const player = z.strictObject({
  ...base,
  status: z.literal('IN_PROGRESS'),
  questionCount: count,
  questions: z.array(z.strictObject(visible)).min(1).max(20),
})
export const result = z.strictObject({
  ...base,
  status: z.literal('SUBMITTED'),
  submittedAt: z.date(),
  totalQuestions: count,
  correctCount: z.int().nonnegative(),
  unansweredCount: z.int().nonnegative(),
  score: z.number().min(0).max(100),
  questions: z
    .array(z.strictObject({ ...full, selectedIndex, isCorrect: z.boolean() }))
    .min(1)
    .max(20),
})
export const summary = result.omit({ questions: true })

export function inconsistent(): never {
  throw new AppError(409, 'INVALID_ATTEMPT', 'Invalid quiz or attempt state.')
}
// Corrupt persisted records must never be reported as client validation errors.
export function checked<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value)
  if (!parsed.success) return inconsistent()
  return parsed.data
}
export function snapshot(value: unknown) {
  return checked(frozen, value)
}
export function selections(data: Snapshot, input: Submission) {
  const allowed = new Set(data.questions.map((q) => q.questionKey))
  const chosen = new Map<string, number | null>()
  for (const { questionKey, selectedIndex } of input.answers) {
    if (!allowed.has(questionKey)) throw new AppError(400, 'VALIDATION_ERROR', 'Unknown question.')
    chosen.set(questionKey, selectedIndex)
  }
  return chosen
}
export function grade(data: Snapshot, chosen: Map<string, number | null>) {
  const answers = data.questions.map(({ questionKey, correctIndex }) => {
    const selectedIndex = chosen.get(questionKey) ?? null
    return {
      snapshotQuestionKey: questionKey,
      selectedIndex,
      isCorrect: selectedIndex === correctIndex,
    }
  })
  const score = (answers.filter((a) => a.isCorrect).length / answers.length) * 100
  return { answers, score }
}
