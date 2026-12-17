import { z } from 'zod'

const text = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !value.includes('\u0000'))
const level = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'])
const status = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'])
export const idSchema = z.uuid().toLowerCase()
const positive = (fallback: number, max: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.int().max(max))
    .default(fallback)

const list = {
  search: text(150, 0).optional(),
  page: positive(1, 100000),
  limit: positive(20, 100),
  sort: z.literal('createdAt:desc').optional(),
}
export const topicQuerySchema = z.strictObject(list)
export const pathQuerySchema = z.strictObject({
  ...list,
  level: level.optional(),
  status: status.optional(),
})
export const pathSchema = z.strictObject({
  title: text(150),
  goal: text(10000),
  level,
  targetDays: z.int().min(1).max(365),
  minutesPerDay: z.int().min(15).max(480),
})
const notEmpty = (data: object) => Object.keys(data).length > 0
export const pathPatchSchema = pathSchema.partial().refine(notEmpty)

export function normalizeLabel(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}
const label = z.string().transform(normalizeLabel).pipe(text(150))
export const topicSchema = z.strictObject({ label })
const itemFields = z.strictObject({
  title: text(150),
  description: text(10000, 0).optional(),
  estimatedMinutes: z.int().min(0).max(2147483647).optional(),
  status: status.optional(),
  topicId: idSchema.optional(),
  topicLabel: label.optional(),
})
export const itemSchema = itemFields.refine(({ topicId, topicLabel }) => !!topicId !== !!topicLabel)
export const itemPatchSchema = itemFields
  .partial()
  .refine(notEmpty)
  .refine(({ topicId, topicLabel }) => !(topicId && topicLabel))
export const orderSchema = z.strictObject({
  orderedIds: z.array(idSchema).refine((ids) => new Set(ids).size === ids.length),
})
export type PathQuery = z.infer<typeof pathQuerySchema>
export type PathInput = z.infer<typeof pathSchema>
export type ItemInput = z.infer<typeof itemSchema>
export type PathPatch = z.infer<typeof pathPatchSchema>
export type ItemPatch = z.infer<typeof itemPatchSchema>

// PATH-02 caps apply only to the preview/confirm flow.
const requestKey = z.uuidv4().toLowerCase()
const aiText = (max: number, min = 1) => text(max, min).refine((s) => !/\p{Surrogate}/u.test(s))
export const generatePath = z.strictObject({
  goal: aiText(1000).refine((value) => Buffer.byteLength(value) <= 2800),
  level,
  targetDays: pathSchema.shape.targetDays,
  minutesPerDay: pathSchema.shape.minutesPerDay,
  requestKey,
  confirmProviderTransfer: z.literal(true),
})
export type GeneratePath = z.output<typeof generatePath>

const modelText = (max: number) =>
  aiText(max).refine((value) => !/<\/?[a-z!][^>]*>|https?:\/\/|www\./iu.test(value))
const duration = z
  .int()
  .positive()
  .max(365 * 480)
const minutes = (items: { estimatedMinutes: number }[]) =>
  items.reduce((sum, item) => sum + item.estimatedMinutes, 0)
export function modelDraft(budget: number) {
  const task = z.strictObject({
    title: modelText(100),
    description: modelText(160),
    topicLabel: modelText(80)
      .transform(normalizeLabel)
      .pipe(modelText(80).refine((v) => !z.uuid().safeParse(v).success)),
    estimatedMinutes: duration.max(budget),
  })
  return z
    .strictObject({ title: modelText(100), items: z.array(task).min(1).max(8) })
    .refine((plan) => minutes(plan.items) <= budget)
}

const confirmedItem = z
  .strictObject({
    title: aiText(150),
    description: aiText(1000, 0),
    estimatedMinutes: duration,
    topicId: idSchema.optional(),
    topicLabel: label.refine((s) => !/\p{Surrogate}/u.test(s)).optional(),
  })
  .refine((item) => !!item.topicId !== !!item.topicLabel)
export const confirmPath = pathSchema
  .extend({
    mode: z.literal('ai'),
    requestKey,
    title: aiText(150),
    goal: aiText(10000),
    items: z.array(confirmedItem).min(1).max(50),
  })
  .refine((plan) => minutes(plan.items) <= plan.targetDays * plan.minutesPerDay)
export type ConfirmPath = z.output<typeof confirmPath>
