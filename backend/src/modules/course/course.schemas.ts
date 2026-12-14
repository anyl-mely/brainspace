import { z } from 'zod'

export const courseLevelSchema = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED'])
export const courseStatusSchema = z.enum(['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'])

const safeText = (maximum: number, minimum = 0) =>
  z
    .string()
    .trim()
    .min(minimum)
    .max(maximum)
    .refine((value) => !value.includes('\u0000'), 'Text must not contain null bytes.')
const fields = {
  title: safeText(150, 1),
  description: safeText(10000),
  category: safeText(80, 1),
  level: courseLevelSchema,
}
export const createCourseSchema = z.strictObject({
  ...fields,
  description: fields.description.optional(),
})
export const updateCourseSchema = z
  .strictObject(fields)
  .partial()
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'At least one editable field is required.',
  )

// Express query strings are scalar strings. Reject arrays, fractions, exponents and unbounded offsets.
function positiveQueryInt(fallback: number, maximum: number) {
  return z
    .string()
    .regex(/^[1-9]\d{0,4}$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximum))
    .optional()
    .transform((value) => value ?? fallback)
}
const listFields = {
  search: safeText(150).optional(),
  category: safeText(80, 1).optional(),
  level: courseLevelSchema.optional(),
  page: positiveQueryInt(1, 1000),
  limit: positiveQueryInt(20, 100),
}
export const catalogQuerySchema = z.strictObject(listFields)
export const instructorQuerySchema = z.strictObject({
  ...listFields,
  status: courseStatusSchema.optional(),
})
export type CreateCourseInput = z.infer<typeof createCourseSchema>
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>
export type CatalogQuery = z.infer<typeof catalogQuerySchema>
export type InstructorQuery = z.infer<typeof instructorQuerySchema>

export const chapterSchema = z.strictObject({ title: safeText(150, 1) })
export const videoUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  }, 'Only HTTPS video links without credentials are allowed.')
const lessonFields = {
  title: safeText(150, 1),
  markdown: safeText(20000),
  videoUrl: videoUrlSchema.nullable(),
}
export const lessonSchema = z.strictObject({
  ...lessonFields,
  markdown: lessonFields.markdown.optional(),
  videoUrl: lessonFields.videoUrl.optional(),
})
export const lessonPatchSchema = z
  .strictObject(lessonFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0)
export const maxLessonsPerChapter = 200
export const reorderSchema = z.strictObject({
  orderedIds: z
    .array(z.uuid())
    .max(maxLessonsPerChapter)
    .refine((ids) => new Set(ids).size === ids.length),
})
const moveId = z.uuid().toLowerCase()
const snapshot = z.array(moveId).max(maxLessonsPerChapter)
export const moveLessonSchema = (lessonId: string) =>
  z
    .strictObject({
      sourceChapterId: moveId,
      destinationChapterId: moveId,
      destinationIndex: z.int().nonnegative(),
      expectedSourceIds: snapshot.min(1),
      expectedDestinationIds: snapshot,
    })
    .refine((input) => input.sourceChapterId !== input.destinationChapterId, {
      path: ['destinationChapterId'],
    })
    .refine((input) => input.destinationIndex <= input.expectedDestinationIds.length, {
      path: ['destinationIndex'],
    })
    .refine(({ expectedSourceIds, expectedDestinationIds }) => {
      const ids = [...expectedSourceIds, ...expectedDestinationIds]
      return expectedSourceIds.includes(lessonId.toLowerCase()) && new Set(ids).size === ids.length
    }, 'Expected distinct lesson IDs including the moved lesson in the source.')
export type MoveLessonInput = z.infer<ReturnType<typeof moveLessonSchema>>
export const moderationSchema = z.strictObject({
  status: z.enum(['PUBLISHED', 'REJECTED']),
  reason: safeText(1000, 1),
  expectedUpdatedAt: z.iso.datetime({ precision: 3 }),
})
export const lifecycleReasonSchema = z.strictObject({ reason: safeText(1000, 1).optional() })
export const adminLifecycleSchema = z.strictObject({ reason: safeText(1000, 1) })

export const progressSchema = z.strictObject({ completed: z.boolean() })
export const pageSchema = z.strictObject({
  page: positiveQueryInt(1, 1000),
  limit: positiveQueryInt(20, 100),
})
export const auditQuerySchema = pageSchema.extend({ courseId: z.uuid().optional() })
export type LessonInput = z.infer<typeof lessonSchema>
export type LessonPatch = z.infer<typeof lessonPatchSchema>
export type PageQuery = z.infer<typeof pageSchema>
