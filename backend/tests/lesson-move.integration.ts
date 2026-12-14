import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import type { Database } from '../src/database/client.js'
import { createCourseRouter } from '../src/modules/course/course.routes.js'
import { createSessionVerifier } from '../src/modules/auth/session-verifier.js'

// Registered inside the existing opt-in suite, after its DB and role checks.
export function registerLessonMoveTests({
  database,
  person,
  bearer,
  fixtureCourse,
  secret,
}: {
  database: () => Database
  person: (name: string) => { id: string }
  bearer: (name: string) => string
  fixtureCourse: (suffix: string, status: 'DRAFT' | 'PUBLISHED') => Promise<{ id: string }>
  secret: string
}) {
  function api(db: Database) {
    const verifySession = createSessionVerifier(db, secret)
    return createApp(readEnv({ NODE_ENV: 'test' }), {
      verifySession,
      courseRouter: createCourseRouter(db, verifySession),
    })
  }
  async function fixture({
    size = 3,
    count = 2,
    status = 'DRAFT',
    high = false,
  }: {
    size?: number
    count?: number
    status?: 'DRAFT' | 'PUBLISHED'
    high?: boolean
  } = {}) {
    const db = database()
    const app = api(db)
    const { id: courseId } = await fixtureCourse('Move', status)
    const createChapter = (sortOrder: number) =>
      db.chapter.create({ data: { courseId, sortOrder, title: 'Chapter ' + sortOrder } })
    const source = await createChapter(1)
    const destination = await createChapter(2)
    const ids = (n: number) => Array.from({ length: n }, () => randomUUID())
    const from = ids(size)
    const to = ids(count)
    const lessonId = from[Math.floor(size / 2)]!
    const originals = [from, to].flatMap((group, k) =>
      group.map((id, i) => ({
        id,
        chapterId: k ? destination.id : source.id,
        sortOrder: high && k && i === count - 1 ? 2147483647 : i * 3,
        title: 'Lesson ' + id,
        markdown: '# Fixture ' + id,
        videoUrl: 'https://example.test/' + id,
        attachmentKey: id === lessonId ? 'fixture/private' : null,
      })),
    )
    await db.lesson.createMany({ data: originals })
    const enrollment = await db.enrollment.create({
      data: { courseId, userId: person('student').id },
    })
    const progress = await db.lessonProgress.create({
      data: { lessonId, enrollmentId: enrollment.id },
    })
    const body = {
      sourceChapterId: source.id,
      destinationChapterId: destination.id,
      destinationIndex: Math.floor(count / 2),
      expectedSourceIds: from,
      expectedDestinationIds: to,
    }
    const path = `/api/v1/courses/${courseId}/lessons/${lessonId}/move`
    const move = (
      patch: Record<string, unknown> = {},
      actor = 'owner',
      url = path,
      server = app,
    ) => {
      const req = request(server).patch(url)
      if (actor) req.set('Authorization', bearer(actor))
      return req.send({ ...body, ...patch })
    }
    async function verify({
      index,
      state = status,
      reordered = false,
      deletedLesson = false,
      deletedChapter = false,
      requestId,
    }: {
      index?: number
      state?: string
      reordered?: boolean
      deletedLesson?: boolean
      deletedChapter?: boolean
      requestId?: string
    } = {}) {
      const moved = index !== undefined
      const left = from.filter(
        (id) => (!moved || id !== lessonId) && (!deletedLesson || id !== from[0]),
      )
      if (reordered) left.reverse()
      const right = [...to]
      if (moved) right.splice(index, 0, lessonId)
      const course = await db.course.findUniqueOrThrow({
        where: { id: courseId },
        include: {
          chapters: {
            orderBy: { sortOrder: 'asc' },
            include: { lessons: { orderBy: { sortOrder: 'asc' } } },
          },
          enrollments: true,
        },
      })
      expect(course.instructorId).toBe(person('owner').id)
      expect(course.status).toBe(state)
      expect(course.enrollments).toEqual([enrollment])
      expect(await db.lessonProgress.findMany({ where: { enrollmentId: enrollment.id } })).toEqual([
        progress,
      ])
      expect(course.chapters.map((ch) => ch.id)).toEqual(
        deletedChapter ? [source.id] : [source.id, destination.id],
      )
      const groups = [left, right]
      for (const [k, ch] of course.chapters.entries()) {
        expect(ch.sortOrder).toBe(k + 1)
        expect(ch.lessons.map((row) => row.id)).toEqual(groups[k])
        for (const [i, row] of ch.lessons.entries()) {
          const original = originals.find((item) => item.id === row.id)!
          expect(row).toMatchObject({
            ...original,
            chapterId: ch.id,
            sortOrder:
              moved || (reordered && !k)
                ? i + 1 + (deletedLesson && !k ? 1 : 0)
                : original.sortOrder,
          })
        }
      }
      const events = await db.courseContentEvent.findMany({ where: { courseId } })
      expect(events).toHaveLength(moved ? 1 : 0)
      if (moved)
        expect(events[0]).toEqual({
          id: expect.any(String),
          createdAt: expect.any(Date),
          eventType: 'LESSON_MOVED',
          actorId: person('owner').id,
          courseId,
          lessonId,
          sourceChapterId: source.id,
          destinationChapterId: destination.id,
          sourceIndex: from.indexOf(lessonId),
          destinationIndex: index,
          requestId: requestId ?? expect.any(String),
        })
      expect(await db.courseModerationLog.count({ where: { courseId } })).toBe(0)
    }
    return { app, courseId, source, destination, from, to, body, lessonId, path, move, verify }
  }
  describe('Move lesson with real constraints and history', () => {
    it.each([
      [1, 0, 0],
      [3, 2, 0],
      [3, 2, 1],
      [3, 2, 2],
      [200, 199, 199],
    ] as const)(
      'moves from %i into %i at %i without replacing resources, enrollment or progress',
      async (size, count, index) => {
        const f = await fixture({ size, count })
        const response = await f.move({ destinationIndex: index }).expect(204)
        expect(response.text).toBe('')
        const requestId = response.headers['x-request-id']
        if (!requestId) throw new Error('Missing move request ID')
        await f.verify({ index, requestId })
        const outline = await request(f.app)
          .get('/api/v1/courses/' + f.courseId + '/content')
          .set('Authorization', bearer('owner'))
          .expect(200)
        expect(outline.body.data.total).toBe(size + count)
        expect(outline.body.data.deletionPolicy).toEqual({
          blockedLessonIds: [f.lessonId],
          blockedChapterIds: [f.destination.id],
        })
        expect(outline.text).not.toContain('fixture/private')
      },
      20000,
    )
    it('enforces authentication, role, ownership and same-course membership', async () => {
      const f = await fixture()
      for (const [actor, status] of [
        ['', 401],
        ['student', 403],
        ['admin', 403],
        ['other', 404],
      ] as const)
        await f.move({}, actor).expect(status)
      const g = await fixture()
      for (const id of [g.destination.id, randomUUID()]) {
        await f.move({ destinationChapterId: id }).expect(404)
        await f.move({ sourceChapterId: id }).expect(404)
      }
      for (const id of [g.lessonId, randomUUID()])
        await f
          .move({ expectedSourceIds: [id] }, 'owner', f.path.replace(f.lessonId, id))
          .expect(404)
      await f.move({}, 'owner', f.path.replace(f.courseId, randomUUID())).expect(404)
      await f.verify()
      await g.verify()
    })
    it.each([{ status: 'PUBLISHED' as const }, { count: 200 }, { high: true }])(
      'rejects policy or range conflict %#',
      async (options) => {
        const f = await fixture(options)
        await f.move().expect(409)
        await f.verify()
      },
    )
    it('rejects stale order in either chapter and repeated submissions', async () => {
      const f = await fixture()
      await f.move({ expectedSourceIds: [...f.from].reverse() }).expect(409)
      await f.move({ expectedDestinationIds: [...f.to].reverse() }).expect(409)
      await f.verify()
      await f.move().expect(204)
      await f.move().expect(409)
      await f.verify({ index: 1 })
    })
    it.each(['temporary', 'audit'])('rolls back when %s phase fails', async (phase) => {
      const f = await fixture()
      let staged = false
      let auditAttempted = false
      const failing = database().$extends({
        query: {
          async $executeRaw({ args, query }) {
            const result = await query(args)
            if (result === f.from.length + f.to.length && !staged) {
              staged = true
              if (phase === 'temporary') throw new Error('Injected failure after staging')
            }
            return result
          },
          courseContentEvent: {
            create({ args, query }) {
              auditAttempted = true
              args.data.sourceIndex = -1 // Actual PostgreSQL CHECK failure after the final ordering.
              return query(args)
            },
          },
        },
      })
      const response = await f
        .move({}, 'owner', f.path, api(failing as unknown as Database))
        .expect(500)
      expect(response.body.error.code).toBe('INTERNAL_ERROR')
      expect(staged).toBe(true)
      expect(auditAttempted).toBe(phase === 'audit')
      await f.verify()
    })
    it('serializes competing moves with exactly one audit event', async () => {
      const f = await fixture()
      const responses = await Promise.all([
        f.move({ destinationIndex: 0 }),
        f.move({ destinationIndex: 1 }),
      ])
      expect(responses.map((r) => r.status).sort()).toEqual([204, 409])
      const index = responses.findIndex((r) => r.status === 204)
      const requestId = responses[index]!.headers['x-request-id']
      if (!requestId) throw new Error('Missing move request ID')
      await f.verify({ index, requestId })
    })
    it('serializes move vs reorder, checking the winning order', async () => {
      const f = await fixture()
      const [move, reorder] = await Promise.all([
        f.move(),
        request(f.app)
          .patch('/api/v1/chapters/' + f.source.id + '/lessons/reorder')
          .set('Authorization', bearer('owner'))
          .send({ orderedIds: [...f.from].reverse() }),
      ])
      expect([move.status, reorder.status].sort()).toEqual([204, 409])
      await f.verify(move.status === 204 ? { index: 1 } : { reordered: true })
    })
    it('serializes move vs submit', async () => {
      const f = await fixture()
      const [move, submit] = await Promise.all([
        f.move(),
        request(f.app)
          .post('/api/v1/courses/' + f.courseId + '/submit')
          .set('Authorization', bearer('owner')),
      ])
      expect(submit.status).toBe(200)
      expect([204, 409]).toContain(move.status)
      await f.verify({ state: 'PENDING', ...(move.status === 204 ? { index: 1 } : {}) })
    })
    it('never moves before a published course is reopened', async () => {
      const f = await fixture({ status: 'PUBLISHED' })
      const [move, reopen] = await Promise.all([
        f.move(),
        request(f.app)
          .post('/api/v1/courses/' + f.courseId + '/reopen-draft')
          .set('Authorization', bearer('owner')),
      ])
      expect(reopen.status).toBe(200)
      expect([204, 409]).toContain(move.status)
      await f.verify({ state: 'DRAFT', ...(move.status === 204 ? { index: 1 } : {}) })
    })
    it('serializes deletion of a different lesson from the source', async () => {
      const f = await fixture()
      const [move, remove] = await Promise.all([
        f.move(),
        request(f.app)
          .delete('/api/v1/lessons/' + f.from[0])
          .set('Authorization', bearer('owner')),
      ])
      expect(remove.status).toBe(204)
      expect([204, 409]).toContain(move.status)
      await f.verify({ deletedLesson: true, ...(move.status === 204 ? { index: 1 } : {}) })
    })
    it('cannot delete a destination after protected progress moves there', async () => {
      const f = await fixture({ count: 0 })
      const [move, remove] = await Promise.all([
        f.move(),
        request(f.app)
          .delete('/api/v1/chapters/' + f.destination.id)
          .set('Authorization', bearer('owner')),
      ])
      expect([move.status, remove.status]).toEqual(move.status === 204 ? [204, 409] : [404, 204])
      await f.verify(move.status === 204 ? { index: 0 } : { deletedChapter: true })
    })
  })
}
