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
