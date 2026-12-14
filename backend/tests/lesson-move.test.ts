import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import type { Database } from '../src/database/client.js'
import { createCourseRouter } from '../src/modules/course/course.routes.js'
import { moveLessonSchema } from '../src/modules/course/course.schemas.js'
import { planLessonMove } from '../src/modules/course/lesson-move.js'

const courseId = randomUUID()
const lessonId = randomUUID()
const sourceChapterId = randomUUID()
const destinationChapterId = randomUUID()
const a = randomUUID()
const b = randomUUID()
const c = randomUUID()
const d = randomUUID()
const body = {
  sourceChapterId,
  destinationChapterId,
  destinationIndex: 1,
  expectedSourceIds: [a, lessonId, b],
  expectedDestinationIds: [c, d],
}
const schema = moveLessonSchema(lessonId)
const rows = (ids: string[]) => ids.map((id, i) => ({ id, sortOrder: i * 4 }))
const source = rows(body.expectedSourceIds)
const destination = rows(body.expectedDestinationIds)

describe('Move lesson contract', () => {
  it.each([
    { sourceChapterId: 'abc' },
    { destinationChapterId: sourceChapterId.toUpperCase() },
    { destinationIndex: -1 },
    { destinationIndex: 1.2 },
    { destinationIndex: 3 },
    { destinationIndex: '1' },
    { expectedSourceIds: [] },
    { expectedSourceIds: [a, b] },
    { expectedSourceIds: [lessonId, lessonId.toUpperCase()] },
    { expectedSourceIds: [lessonId, 'bad'] },
    { expectedDestinationIds: [c, c] },
    { expectedDestinationIds: [lessonId] },
    { expectedDestinationIds: [a] },
    { expectedDestinationIds: ['bad'] },
    { expectedDestinationIds: undefined },
    { expectedSourceIds: [lessonId, ...Array.from({ length: 200 }, () => randomUUID())] },
    { expectedDestinationIds: Array.from({ length: 201 }, () => randomUUID()) },
    { status: 'DRAFT' },
    { actorId: randomUUID() },
    { sortOrder: 12 },
  ])('rejects invalid input %#', (patch) => {
    expect(schema.safeParse({ ...body, ...patch }).success).toBe(false)
  })
  it('normalizes UUIDs and allows moving the only lesson into an empty chapter', () => {
    const input = schema.parse({
      ...body,
      expectedSourceIds: [lessonId.toUpperCase()],
      expectedDestinationIds: [],
      destinationIndex: 0,
    })
    expect(planLessonMove(rows([lessonId]), [], lessonId, input)).toEqual({
      base: 1,
      sourceIndex: 0,
      finalPositions: [{ id: lessonId, sortOrder: 1 }],
    })
  })
  it.each([
    [0, [lessonId, c, d]],
    [1, [c, lessonId, d]],
    [2, [c, d, lessonId]],
  ] as const)('inserts at zero-based index %d and compacts gaps', (index, ids) => {
    const plan = planLessonMove(source, destination, lessonId, { ...body, destinationIndex: index })
    expect(plan.sourceIndex).toBe(1)
    expect(plan.base).toBe(8)
    expect(plan.finalPositions.map((row) => row.id)).toEqual([a, b, ...ids])
    expect(plan.finalPositions.map((row) => row.sortOrder)).toEqual([1, 2, 1, 2, 3])
  })
  it.each([
    { expectedSourceIds: [b, lessonId, a] },
    { expectedDestinationIds: [d, c] },
    { expectedSourceIds: [lessonId, b] },
    { expectedDestinationIds: [c] },
  ])('rejects stale order or membership %#', (patch) => {
    expect(() => planLessonMove(source, destination, lessonId, { ...body, ...patch })).toThrow(
      expect.objectContaining({ status: 409 }),
    )
  })
  it('checks the final chapter limit and the entire temporary Int32 range', () => {
    const full = Array.from({ length: 200 }, () => randomUUID())
    expect(() =>
      planLessonMove(source, rows(full), lessonId, { ...body, expectedDestinationIds: full }),
    ).toThrow(/limit/)
    const high = (max: number) =>
      planLessonMove(source, [destination[0]!, { id: d, sortOrder: max }], lessonId, body)
    expect(high(2147483642).base).toBe(2147483642)
    expect(() => high(2147483643)).toThrow(expect.objectContaining({ status: 409 }))
  })
})

describe('Move authorization inside the write transaction', () => {
  const path = `/api/v1/courses/${courseId}/lessons/${lessonId}/move`
  function setup(role: string | null, owned: boolean, status: string) {
    const tx = {
      session: { findFirst: vi.fn().mockResolvedValue(role ? { user: { role } } : null) },
      $queryRaw: vi.fn().mockResolvedValue(owned ? [{ id: courseId }] : []),
      course: { findUniqueOrThrow: vi.fn().mockResolvedValue({ status }) },
      $executeRaw: vi.fn(),
    }
    const transaction = vi.fn((fn) => fn(tx))
    const db = { $transaction: transaction } as unknown as Database
    const verify = async () => ({
      id: randomUUID(),
      sessionId: randomUUID(),
      role: 'INSTRUCTOR' as const,
    })
    const app = createApp(readEnv({ NODE_ENV: 'test', CLIENT_URL: 'http://localhost:5173' }), {
      courseRouter: createCourseRouter(db, verify),
    })
    return { app, tx, transaction }
  }
  it.each([
    [null, true, 'DRAFT', 401, 'UNAUTHENTICATED'],
    ['STUDENT', true, 'DRAFT', 403, 'FORBIDDEN'],
    ['INSTRUCTOR', false, 'PUBLISHED', 404, 'NOT_FOUND'],
    ...['PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'].map(
      (status) => ['INSTRUCTOR', true, status, 409, 'CONFLICT'] as const,
    ),
  ] as const)('rejects %s owner=%s status=%s', async (role, owned, status, http, code) => {
    const { app, tx, transaction } = setup(role, owned, status)
    const response = await request(app)
      .patch(path)
      .set('Authorization', 'Bearer fixture')
      .send(body)
    expect(response.status).toBe(http)
    expect(response.body).toMatchObject({
      success: false,
      error: { code, requestId: response.headers['x-request-id'] },
    })
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      isolationLevel: 'Serializable',
    })
    expect(tx.$executeRaw).not.toHaveBeenCalled()
  })
  it('maps invalid paths and bodies to sanitized validation errors before the transaction', async () => {
    const { app, transaction } = setup('INSTRUCTOR', true, 'DRAFT')
    for (const url of [path.replace(lessonId, 'oops'), path.replace(courseId, 'oops'), path]) {
      const response = await request(app)
        .patch(url)
        .set('Authorization', 'Bearer fixture')
        .send(url === path ? { ...body, extra: 'private text' } : body)
      expect(response.status).toBe(400)
      expect(response.body.error.code).toBe('VALIDATION_ERROR')
      expect(response.text).not.toContain('private text')
    }
    expect(transaction).not.toHaveBeenCalled()
  })
})
