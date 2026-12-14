import { Prisma } from '../../generated/prisma/client.js'
import { maxLessonsPerChapter, type MoveLessonInput } from './course.schemas.js'
import { conflict, notFound } from './course.service.js'

type Position = { id: string; sortOrder: number }

function matchesSnapshot(rows: Position[], ids: string[]) {
  return rows.length === ids.length && rows.every(({ id }, i) => id === ids[i])
}

export function planLessonMove(
  source: Position[],
  destination: Position[],
  lessonId: string,
  input: MoveLessonInput,
) {
  const sourceIndex = source.findIndex((lesson) => lesson.id === lessonId)
  if (
    sourceIndex < 0 ||
    !matchesSnapshot(source, input.expectedSourceIds) ||
    !matchesSnapshot(destination, input.expectedDestinationIds)
  )
    throw conflict('The curriculum changed. Reload before moving a lesson.')
  if (destination.length >= maxLessonsPerChapter) throw conflict('Lesson limit reached.')

  const sourceIds = source.map(({ id }) => id)
  const destinationIds = destination.map(({ id }) => id)
  sourceIds.splice(sourceIndex, 1)
  destinationIds.splice(input.destinationIndex, 0, lessonId)
  // Legacy order may start at zero or contain gaps. Stay above BOTH current and final ranges.
  const base = Math.max(
    sourceIds.length,
    destinationIds.length,
    ...source.map((row) => row.sortOrder),
    ...destination.map((row) => row.sortOrder),
  )
  if (base + source.length + destination.length > 2_147_483_647)
    throw conflict('Insufficient temporary lesson positions.')
  const finalPositions = [sourceIds, destinationIds].flatMap((ids) =>
    ids.map((id, index) => ({ id, sortOrder: index + 1 })),
  )
  return { sourceIndex, base, finalPositions }
}

export async function moveDraftLesson(
  tx: Prisma.TransactionClient,
  courseId: string,
  lessonId: string,
  input: MoveLessonInput,
) {
  const { sourceChapterId, destinationChapterId } = input
  const chapters = await tx.chapter.findMany({
    where: { courseId, id: { in: [sourceChapterId, destinationChapterId] } },
    select: {
      id: true,
      lessons: { orderBy: { sortOrder: 'asc' }, select: { id: true, sortOrder: true } },
    },
  })
  const source = chapters.find((chapter) => chapter.id === sourceChapterId)
  const destination = chapters.find((chapter) => chapter.id === destinationChapterId)
  if (!source || !destination || source.id === destination.id) throw notFound()
  // A concurrent move within this course is stale. Never reveal an out-of-scope lesson.
  if (
    !source.lessons.some((row) => row.id === lessonId) &&
    !(await tx.lesson.findFirst({
      where: { id: lessonId, chapter: { courseId } },
      select: { id: true },
    }))
  )
    throw notFound()
  const { sourceIndex, base, finalPositions } = planLessonMove(
    source.lessons,
    destination.lessons,
    lessonId,
    input,
  )

  // Batch each pass so even two full chapters fit the interactive transaction budget.
  const temporary = finalPositions.map(
    ({ id }, i) => Prisma.sql`(${id}::uuid, ${base + i + 1}::int)`,
  )
  const staged = await tx.$executeRaw`
    UPDATE lessons AS l SET sort_order = p.position
    FROM (VALUES ${Prisma.join(temporary)}) AS p(id, position)
    WHERE l.id = p.id`
  if (staged !== finalPositions.length) throw conflict('Lesson positions changed.')

  const final = finalPositions.map(
    ({ id, sortOrder }) => Prisma.sql`(${id}::uuid, ${sortOrder}::int)`,
  )
  const updated = await tx.$executeRaw`
    UPDATE lessons AS l
    SET chapter_id = CASE WHEN l.id = ${lessonId}::uuid THEN ${destinationChapterId}::uuid ELSE l.chapter_id END,
        sort_order = p.position, updated_at = CURRENT_TIMESTAMP
    FROM (VALUES ${Prisma.join(final)}) AS p(id, position)
    WHERE l.id = p.id`
  if (updated !== finalPositions.length) throw conflict('Lesson positions changed.')
  return sourceIndex
}
