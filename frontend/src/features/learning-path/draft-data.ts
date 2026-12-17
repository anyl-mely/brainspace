import { z } from 'zod'
import { receiptUuid } from '../../lib/receipt'
import { normalizeLabel, pathFields, itemFields } from './path-data'

export type Fields = z.output<typeof pathFields>
export type Goals = Omit<Fields, 'title'>
export type Task = {
  key: string
  title: string
  description: string
  topicLabel: string
  topicId?: string
  estimatedMinutes: number
}
export const pathReceipt = (owner: string, key: string) =>
  receiptUuid(['learning-path-create/v1', owner, key])
export const bytes = (text: string) => new TextEncoder().encode(text).length
export const goals = pathFields.omit({ title: true }).extend({
  goal: pathFields.shape.goal
    .max(1000)
    .refine((v) => bytes(v) <= 2800 && !/\p{Surrogate}/u.test(v)),
})
const safeText = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .refine(
      (v) => !v.includes('\0') && !/\p{Surrogate}|<\/?[a-z!][^>]*>|https?:\/\/|www\./iu.test(v),
    )
export function previewFor(input: Goals) {
  return goals
    .extend({
      title: safeText(100),
      items: z
        .array(
          z.strictObject({
            title: safeText(100),
            description: safeText(160),
            topicLabel: safeText(80).refine(
              (v) => normalizeLabel(v) === v && !z.uuid().safeParse(v).success,
            ),
            estimatedMinutes: z.int().positive(),
          }),
        )
        .min(1)
        .max(8),
    })
    .refine(
      (plan) =>
        plan.goal === input.goal &&
        plan.level === input.level &&
        plan.targetDays === input.targetDays &&
        plan.minutesPerDay === input.minutesPerDay &&
        totalMinutes(plan.items) <= input.targetDays * input.minutesPerDay,
    )
}
export type Preview = z.output<ReturnType<typeof previewFor>>
export const editTask = itemFields.omit({ status: true }).extend({
  description: itemFields.shape.description.max(1000),
  estimatedMinutes: z
    .int()
    .min(1)
    .max(365 * 480),
})
export const totalMinutes = (items: { estimatedMinutes: number }[]) =>
  items.reduce((n, t) => n + t.estimatedMinutes, 0)
export const minutesText = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + ' phút'
export function toConfirmation(fields: Fields, tasks: Task[]) {
  const path = pathFields.safeParse(fields)
  if (!path.success) return 'Kiểm tra tiêu đề, mục tiêu, trình độ và thời gian học.'
  if (!tasks.length) return 'Thêm ít nhất một nhiệm vụ trước khi lưu.'
  if (tasks.length > 50) return 'Bản nháp chỉ được có tối đa 50 nhiệm vụ.'
  const items = []
  for (const t of tasks) {
    const { title, description, estimatedMinutes, topicLabel, topicId } = t
    const row = editTask.safeParse({ title, description, estimatedMinutes, topicLabel })
    if (!row.success) return 'Kiểm tra thông tin nhiệm vụ và chủ đề.'
    const { topicLabel: label, ...rest } = row.data
    items.push({ ...rest, ...(topicId ? { topicId } : { topicLabel: label }) })
  }
  if (totalMinutes(items) > fields.targetDays * fields.minutesPerDay)
    return 'Tổng thời lượng vượt ngân sách. Hãy giảm số phút hoặc tăng thời gian học.'
  const data = { mode: 'ai', ...path.data, items }
  if (bytes(JSON.stringify({ ...data, requestKey: '0'.repeat(36) })) > 102400)
    return 'Bản nháp vượt 100 KiB. Hãy rút gọn nội dung trước khi lưu.'
  return data
}
