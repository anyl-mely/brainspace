import { z } from 'zod'

export const overviewPath = '/enrollments/me/overview'
const count = z.number().int().nonnegative()
const progress = z
  .object({
    completed: count,
    total: count,
    percent: count.max(100),
  })
  .refine((row) => row.completed <= row.total)
const event = z.object({
  at: z.iso.datetime(),
  courseId: z.uuid(),
  courseTitle: z.string(),
})

export const overviewSchema = z.object({
  asOf: z.iso.datetime(),
  stats: z.object({
    enrolled: count,
    unavailable: count,
    inProgress: count,
    completedCourses: count,
    completedLessons: count,
  }),
  courses: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        progress: progress.nullable(),
      }),
    )
    .max(3),
  nextLesson: z
    .object({
      id: z.uuid(),
      title: z.string(),
      courseId: z.uuid(),
      courseTitle: z.string(),
      chapterTitle: z.string(),
    })
    .nullable(),
  activity: z
    .array(
      z.union([
        event.extend({ lessonId: z.uuid(), lessonTitle: z.string() }),
        event.extend({ lessonId: z.null(), lessonTitle: z.null() }),
      ]),
    )
    .max(5),
})

export type LearningOverview = z.infer<typeof overviewSchema>
