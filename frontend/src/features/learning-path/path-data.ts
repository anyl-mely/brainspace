import { z } from 'zod'
import { levelSchema, pageOf } from '../course/course-data'

export const statuses = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'])
export const statusLabel = {
  NOT_STARTED: 'Chưa bắt đầu',
  IN_PROGRESS: 'Đang học',
  COMPLETED: 'Đã hoàn thành',
}
const text = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !value.includes('\u0000'))
export const pathFields = z.strictObject({
  title: text(150),
  goal: text(10000),
  level: levelSchema,
  targetDays: z.int().min(1).max(365),
  minutesPerDay: z.int().min(15).max(480),
})
export function normalizeLabel(label: string) {
  return label.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}
export const itemFields = z.strictObject({
  title: text(150),
  description: text(10000, 0),
  topicLabel: z.string().transform(normalizeLabel).pipe(text(150)),
  estimatedMinutes: z.int().min(0).max(2147483647),
  status: statuses,
})
const topicSchema = z.object({ id: z.uuid(), label: z.string() })
export const topicsSchema = pageOf(topicSchema)
export const itemSchema = z.object({
  id: z.uuid(),
  pathId: z.uuid(),
  topicId: z.uuid(),
  topic: topicSchema,
  title: z.string(),
  description: z.string(),
  estimatedMinutes: z.int().nonnegative(),
  sortOrder: z.int().nonnegative(),
  status: statuses,
})
export const pathSchema = z.object({
  ...pathFields.shape,
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  completed: z.int().nonnegative(),
  total: z.int().nonnegative(),
  progress: z.number().min(0).max(100),
  status: statuses,
})
export const pathsSchema = pageOf(pathSchema).extend({ generationEnabled: z.boolean().optional() })
export const detailSchema = pathSchema.extend({ items: z.array(itemSchema) })
export type LearningPath = z.infer<typeof pathSchema>
export type PathItem = z.infer<typeof itemSchema>
export type PathWithItems = z.infer<typeof detailSchema>
export type Topic = z.infer<typeof topicSchema>

// Omit untouched fields so a metadata edit cannot revert progress from another tab.
export function changedFields(values: Record<string, unknown>, original?: Record<string, unknown>) {
  if (!original) return values
  return Object.fromEntries(
    Object.entries(values).filter(([field, value]) => original[field] !== value),
  )
}

export function listParams(params: URLSearchParams) {
  const result = new URLSearchParams()
  const search = text(150).safeParse(params.get('search'))
  const status = statuses.safeParse(params.get('status'))
  const level = levelSchema.safeParse(params.get('level'))
  const page = params.get('page') ?? ''
  if (search.success) result.set('search', search.data)
  if (status.success) result.set('status', status.data)
  if (level.success) result.set('level', level.data)
  if (/^[1-9]\d{0,5}$/.test(page) && Number(page) > 1 && Number(page) <= 100000)
    result.set('page', page)
  return result
}
export function suffix(params: URLSearchParams) {
  return params.size ? '?' + params.toString() : ''
}
