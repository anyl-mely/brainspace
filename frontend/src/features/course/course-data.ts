import { z } from 'zod'
export const levelSchema = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'])
export const courseStatusSchema = z.enum(['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'])
export const levelLabel: Record<z.infer<typeof levelSchema>, string> = {
  BEGINNER: 'Cơ bản',
  INTERMEDIATE: 'Trung cấp',
  ADVANCED: 'Nâng cao',
}
export const courseStatusLabel: Record<z.infer<typeof courseStatusSchema>, string> = {
  DRAFT: 'Bản nháp',
  PENDING: 'Chờ kiểm duyệt',
  PUBLISHED: 'Đã xuất bản',
  REJECTED: 'Bị từ chối',
  ARCHIVED: 'Đã lưu trữ',
}
export const courseSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  level: levelSchema,
  status: courseStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  instructor: z.object({ displayName: z.string() }),
  chapterCount: z.number().int().nonnegative(),
})
export const managedSchema = courseSchema.extend({
  instructorId: z.uuid(),
  moderationReason: z.string().nullable(),
  enrollmentCount: z.number().int().nonnegative(),
})
export const detailSchema = z.union([managedSchema, courseSchema])
export const paginationSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
})
export function pageOf<T>(schema: z.ZodType<T>) {
  return z.object({ items: z.array(schema), pagination: paginationSchema })
}
export const catalogSchema = pageOf(courseSchema)
export const managedListSchema = pageOf(managedSchema)
export const maxLessonsPerChapter = 200
const outlineLesson = z.object({ id: z.uuid(), title: z.string(), sortOrder: z.number().int() })
export const outlineChapter = outlineLesson.extend({ lessons: z.array(outlineLesson) })
export const outlineSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: courseStatusSchema,
  chapters: z.array(outlineChapter),
  completedIds: z.array(z.uuid()),
  total: z.number().int().nonnegative(),
  progress: z.number().min(0).max(100),
  canManage: z.boolean(),
  canRestore: z.boolean().optional(),
  deletionPolicy: z
    .object({ blockedLessonIds: z.array(z.uuid()), blockedChapterIds: z.array(z.uuid()) })
    .optional(),
})
export const lessonDetailSchema = outlineLesson.extend({
  chapterId: z.uuid(),
  courseId: z.uuid(),
  markdown: z.string(),
  videoUrl: z.string().nullable(),
  completed: z.boolean(),
  canComplete: z.boolean(),
})
export const membershipSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  enrolledAt: z.string(),
})
export const enrollmentSchema = z
  .object({
    id: z.uuid(),
    enrolledAt: z.string(),
    course: courseSchema.pick({ id: true, title: true, status: true, instructor: true }),
    total: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    progress: z.number().min(0).max(100),
    available: z.boolean(),
  })
  .refine((row) => row.completed <= row.total)
export function learningStatus({
  available,
  total,
  completed,
}: Pick<z.infer<typeof enrollmentSchema>, 'available' | 'total' | 'completed'>) {
  if (!available) return 'UNAVAILABLE'
  if (total === 0) return 'EMPTY'
  if (completed === 0) return 'NOT_STARTED'
  return completed === total ? 'COMPLETED' : 'IN_PROGRESS'
}
export const learningLabels = {
  UNAVAILABLE: { label: 'Tạm thời không khả dụng', action: null },
  EMPTY: { label: 'Chưa có bài học', action: null },
  NOT_STARTED: { label: 'Chưa hoàn thành bài nào', action: 'Bắt đầu học' },
  IN_PROGRESS: { label: 'Đang học', action: 'Tiếp tục học' },
  COMPLETED: { label: 'Đã hoàn thành', action: 'Xem lại' },
}
export const studentsSchema = pageOf(
  z.object({
    id: z.uuid(),
    enrolledAt: z.string(),
    user: z.object({ id: z.uuid(), displayName: z.string() }),
    completed: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    progress: z.number().min(0).max(100),
  }),
)
export const auditSchema = pageOf(
  z.object({
    id: z.uuid(),
    createdAt: z.string(),
    actorId: z.uuid(),
    actorRole: z.enum(['ADMIN', 'INSTRUCTOR']),
    actorDisplayName: z.string().nullable(),
    courseId: z.uuid(),
    courseTitle: z.string(),
    beforeStatus: courseStatusSchema,
    afterStatus: courseStatusSchema,
    reason: z.string(),
  }),
)
export const courseAnalyticsSchema = z.object({
  total: z.number().int().nonnegative(),
  draft: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  published: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
  archived: z.number().int().nonnegative(),
})

export const progressSchema = z
  .object({
    completed: z.boolean(),
    total: z.number().int().nonnegative(),
    completedCount: z.number().int().nonnegative(),
    progress: z.number().min(0).max(100),
  })
  .refine((row) => row.completedCount <= row.total)
const text = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((v) => !v.includes('\u0000'))
export const metadataInputSchema = z.strictObject({
  title: text(150, 1),
  category: text(80, 1),
  description: text(10000),
  level: levelSchema,
})
export function safeHttpsUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && value.length <= 2048
      ? url.href
      : null
  } catch {
    return null
  }
}
export const lessonInputSchema = z.strictObject({
  title: text(150, 1),
  markdown: text(20000),
  videoUrl: z
    .string()
    .trim()
    .refine((v) => safeHttpsUrl(v) !== null)
    .nullable(),
})
export type Course = z.infer<typeof courseSchema>
export type ManagedCourse = z.infer<typeof managedSchema>
export type MetadataInput = z.infer<typeof metadataInputSchema>
export type Outline = z.infer<typeof outlineSchema>
export type LessonDetail = z.infer<typeof lessonDetailSchema>
export function buildCourseQuery(page: number, filters: Record<string, string> = {}) {
  const params = new URLSearchParams({ page: String(page), limit: '20' })
  for (const [key, value] of Object.entries(filters))
    if (value.trim()) params.set(key, value.trim())
  return params.toString()
}
export function catalogSuffix(role: string | undefined, search: string) {
  return role === 'INSTRUCTOR' ? catalogHint(search) : ''
}
export function catalogHint(search: string) {
  const hints = new URLSearchParams(search).getAll('workspace')
  return hints.length === 1 && hints[0] === 'learning' ? '?workspace=learning' : ''
}
export function readCatalogSearch(search: string) {
  const params = new URLSearchParams(search)
  function single(key: string, max: number) {
    const values = params.getAll(key)
    const value = values.length === 1 ? values[0].trim() : ''
    return value.length <= max && !/[\p{Cc}\uFFFD]/u.test(value) ? value : ''
  }
  const level = levelSchema.safeParse(single('level', 20))
  const page = single('page', 4)
  return {
    page: /^[1-9]\d{0,3}$/.test(page) && Number(page) <= 1000 ? Number(page) : 1,
    filters: {
      search: single('search', 150),
      category: single('category', 80),
      level: level.success ? level.data : '',
    },
  }
}

export function catalogSearch(hint: string, filters: Record<string, string>, page = 1) {
  const params = new URLSearchParams(buildCourseQuery(page, filters))
  params.delete('limit')
  if (page === 1) params.delete('page')
  if (hint) params.set('workspace', 'learning')
  return params.size ? '?' + params.toString() : ''
}

export function shiftOrder(ids: readonly string[], id: string, direction: -1 | 1) {
  const result = [...ids]
  const index = result.indexOf(id)
  const next = index + direction
  if (index < 0 || next < 0 || next >= ids.length) return result
  result.splice(index, 1)
  result.splice(next, 0, id)
  return result
}

export const emptyResponse = z.undefined()
