import { randomBytes, randomUUID } from 'node:crypto'
import { hash } from 'bcryptjs'
import { SignJWT } from 'jose'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import {
  createSessionVerifier,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../src/modules/auth/session-verifier.js'
import { createCourseRouter } from '../src/modules/course/course.routes.js'
import { registerLessonMoveTests } from './lesson-move.integration.js'

const enabled = process.env.BRAINSPACE_RUN_DB_TESTS === '1'
const secret = 'm2b-isolated-integration-signing-secret-only'
const run = randomUUID()
const marker = `M2B-${run}`
let db: Database | undefined
let app: ReturnType<typeof createApp>
const fixtureIds: string[] = []
const people: Record<string, { id: string; token: string }> = {}
const input = {
  title: `${marker} React`,
  description: 'Metadata only',
  category: marker,
  level: 'BEGINNER' as const,
}
function database() {
  if (!db) throw new Error('Test database unavailable')
  return db
}
function person(name: string) {
  const entry = people[name]
  if (!entry) throw new Error('Missing fixture')
  return entry
}
function bearer(name: string) {
  return `Bearer ${person(name).token}`
}
async function makeUser(
  name: string,
  role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN',
  passwordHash: string,
) {
  const client = database()
  const user = await client.user.create({
    data: {
      email: `${name}-${run}@example.test`,
      displayName: `M2B ${name}`,
      role,
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  })
  fixtureIds.push(user.id)
  const session = await client.session.create({
    data: {
      userId: user.id,
      refreshHash: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 600000),
    },
  })
  const token = await new SignJWT({ sid: session.id })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(secret))
  people[name] = { id: user.id, token }
}
async function fixtureCourse(
  suffix: string,
  status: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED' | 'ARCHIVED',
  extra: { level?: 'BEGINNER' | 'ADVANCED'; category?: string } = {},
) {
  return database().course.create({
    data: {
      ...input,
      title: `${marker} ${suffix}`,
      instructorId: person('owner').id,
      status,
      ...(status === 'REJECTED' ? { moderationReason: 'Private test reason' } : {}),
      ...extra,
    },
  })
}

describe.skipIf(!enabled)('M2-B course integration on isolated PostgreSQL', () => {
  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL)
      throw new Error('Explicit test DB configuration required.')
    const url = new URL(process.env.DATABASE_URL)
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.hostname !== '127.0.0.1' ||
      url.port !== '5434' ||
      url.pathname !== '/brainspace_test' ||
      url.username !== 'brainspace_app' ||
      url.search ||
      url.hash
    )
      throw new Error('Refusing non-test database.')
    db = createDatabase(process.env.DATABASE_URL)
    const rows = await db.$queryRaw<
      { db: string; role: string }[]
    >`SELECT current_database() AS db, current_user AS role`
    if (rows[0]?.db !== 'brainspace_test' || rows[0]?.role !== 'brainspace_app')
      throw new Error('Unexpected test database identity.')
    const passwordHash = await hash('M2B-test-password-not-for-production', 12)
    await makeUser('owner', 'INSTRUCTOR', passwordHash)
    await makeUser('other', 'INSTRUCTOR', passwordHash)
    await makeUser('student', 'STUDENT', passwordHash)
    await makeUser('admin', 'ADMIN', passwordHash)
    await makeUser('admin2', 'ADMIN', passwordHash)
    await makeUser('reader', 'STUDENT', passwordHash)
    await makeUser('peer', 'INSTRUCTOR', passwordHash)
    await makeUser('returning', 'STUDENT', passwordHash)
    await makeUser('active', 'STUDENT', passwordHash)
    const verifySession = createSessionVerifier(db, secret)
    app = createApp(readEnv({ NODE_ENV: 'test', CLIENT_URL: 'http://localhost:5173' }), {
      verifySession,
      courseRouter: createCourseRouter(db, verifySession),
    })
  }, 30000)
  afterAll(async () => {
    if (!db) return
    try {
      if (fixtureIds.length) {
        await db.$transaction([
          db.courseModerationLog.deleteMany({ where: { actorId: { in: fixtureIds } } }),
          db.enrollment.deleteMany({
            where: { userId: { in: fixtureIds }, course: { instructorId: { in: fixtureIds } } },
          }),
          db.course.deleteMany({ where: { instructorId: { in: fixtureIds } } }),
          db.user.deleteMany({ where: { id: { in: fixtureIds } } }),
        ])
      }
    } finally {
      await db.$disconnect()
    }
  })
  it('enforces create role, derives ownership, validates editable fields, and supports draft CRUD', async () => {
    expect((await request(app).post('/api/v1/courses').send(input)).status).toBe(401)
    expect(
      (
        await request(app)
          .post('/api/v1/courses')
          .set('Authorization', bearer('student'))
          .send(input)
      ).status,
    ).toBe(403)
    expect(
      (await request(app).post('/api/v1/courses').set('Authorization', bearer('admin')).send(input))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .post('/api/v1/courses')
          .set('Authorization', bearer('owner'))
          .send({ ...input, status: 'PUBLISHED' })
      ).status,
    ).toBe(400)
    const created = await request(app)
      .post('/api/v1/courses')
      .set('Authorization', bearer('owner'))
      .send(input)
    expect(created.status).toBe(201)
    expect(created.body.data).toMatchObject({
      status: 'DRAFT',
      instructorId: person('owner').id,
      enrollmentCount: 0,
    })
    const id: string = created.body.data.id
    expect((await request(app).get(`/api/v1/courses/${id}`)).status).toBe(404)
    expect(
      (await request(app).get(`/api/v1/courses/${id}`).set('Authorization', bearer('other')))
        .status,
    ).toBe(404)
    expect(
      (await request(app).get(`/api/v1/courses/${id}`).set('Authorization', bearer('admin')))
        .status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/courses/${id}`)
          .set('Authorization', bearer('other'))
          .send({ title: 'Forbidden' })
      ).status,
    ).toBe(404)
    expect(
      (await request(app).delete(`/api/v1/courses/${id}`).set('Authorization', bearer('other')))
        .status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/v1/courses/${id}`)
          .set('Authorization', bearer('owner'))
          .send({ instructorId: person('other').id })
      ).status,
    ).toBe(400)
    const updated = await request(app)
      .patch(`/api/v1/courses/${id}`)
      .set('Authorization', bearer('owner'))
      .send({ title: `${marker} Updated` })
    expect(updated.status).toBe(200)
    expect(updated.body.data.title).toBe(`${marker} Updated`)
    expect(
      (await request(app).delete(`/api/v1/courses/${id}`).set('Authorization', bearer('owner')))
        .status,
    ).toBe(204)
    expect(await database().course.findUnique({ where: { id } })).toBeNull()
  })
  it('catalog returns only published metadata, filters and paginates without exposing private fields', async () => {
    const published = await fixtureCourse('Public 100%_ literal', 'PUBLISHED')
    await fixtureCourse('Public second', 'PUBLISHED')
    await fixtureCourse('Public advanced', 'PUBLISHED', { level: 'ADVANCED' })
    await fixtureCourse('Private pending', 'PENDING')
    const rejected = await fixtureCourse('Private rejected', 'REJECTED')
    await database().chapter.create({
      data: {
        courseId: published.id,
        title: 'Private chapter fixture',
        sortOrder: 1,
        lessons: {
          create: { title: 'Secret lesson fixture', markdown: 'Private lesson body', sortOrder: 1 },
        },
      },
    })
    const list = await request(app).get('/api/v1/courses').query({
      search: marker.toLowerCase(),
      category: marker,
      level: 'BEGINNER',
      limit: 1,
      page: 1,
    })
    expect(list.status).toBe(200)
    expect(list.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2 })
    const second = await request(app)
      .get('/api/v1/courses')
      .query({ category: marker, level: 'BEGINNER', limit: 1, page: 2 })
    expect(second.body.data.items[0].id).not.toBe(list.body.data.items[0].id)
    const literal = await request(app)
      .get('/api/v1/courses')
      .query({ category: marker, search: '100%_' })
    expect(literal.body.data.pagination.total).toBe(1)
    const detail = await request(app).get(`/api/v1/courses/${published.id}`)
    expect(detail.status).toBe(200)
    expect(detail.body.data).toMatchObject({
      status: 'PUBLISHED',
      chapterCount: 1,
      instructor: { displayName: 'M2B owner' },
    })
    for (const field of [
      'instructorId',
      'moderationReason',
      'enrollmentCount',
      'chapters',
      'lessons',
      'markdown',
      '_count',
    ])
      expect(detail.body.data).not.toHaveProperty(field)
    expect(Object.keys(detail.body.data.instructor)).toEqual(['displayName'])
    expect((await request(app).get(`/api/v1/courses/${rejected.id}`)).status).toBe(404)
    expect(
      (
        await request(app)
          .get(`/api/v1/courses/${published.id}`)
          .set('Authorization', 'Bearer invalid')
      ).status,
    ).toBe(401)
    expect((await request(app).get('/api/v1/courses').query({ status: 'DRAFT' })).status).toBe(400)
  })
  it('limits instructor list to owner and rejects edits outside DRAFT', async () => {
    const pending = await fixtureCourse('Owner pending', 'PENDING')
    expect(
      (await request(app).get('/api/v1/instructor/courses').set('Authorization', bearer('student')))
        .status,
    ).toBe(403)
    const owned = await request(app)
      .get('/api/v1/instructor/courses')
      .set('Authorization', bearer('owner'))
      .query({ status: 'PENDING', search: marker })
    expect(owned.status).toBe(200)
    expect(owned.body.data.items.length).toBeGreaterThan(0)
    for (const row of owned.body.data.items)
      expect(row).toMatchObject({ instructorId: person('owner').id, status: 'PENDING' })
    const other = await request(app)
      .get('/api/v1/instructor/courses')
      .set('Authorization', bearer('other'))
      .query({ search: marker })
    expect(other.body.data.pagination.total).toBe(0)
    for (const status of ['PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'] as const) {
      const row =
        status === 'PENDING' ? pending : await fixtureCourse(`Immutable ${status}`, status)
      expect(
        (
          await request(app)
            .patch(`/api/v1/courses/${row.id}`)
            .set('Authorization', bearer('owner'))
            .send({ title: 'Blocked' })
        ).status,
      ).toBe(409)
      expect(
        (
          await request(app)
            .delete(`/api/v1/courses/${row.id}`)
            .set('Authorization', bearer('owner'))
        ).status,
      ).toBe(409)
      expect((await database().course.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
        status,
      )
    }
  })
  it('protects enrolled courses from deletion and allows archived metadata only to entitled readers', async () => {
    // Directly seed boundary states to exercise independent metadata and deletion rules.
    const draft = await fixtureCourse('Draft with prior enrollment', 'DRAFT')
    const archived = await fixtureCourse('Archived with enrollment', 'ARCHIVED')
    for (const courseId of [draft.id, archived.id])
      await database().enrollment.create({ data: { courseId, userId: person('student').id } })
    expect(
      (
        await request(app)
          .delete(`/api/v1/courses/${draft.id}`)
          .set('Authorization', bearer('owner'))
      ).status,
    ).toBe(409)
    expect(await database().enrollment.count({ where: { courseId: draft.id } })).toBe(1)
    expect((await request(app).get(`/api/v1/courses/${archived.id}`)).status).toBe(404)
    expect(
      (
        await request(app)
          .get(`/api/v1/courses/${archived.id}`)
          .set('Authorization', bearer('other'))
      ).status,
    ).toBe(404)
    expect(
      (
        await request(app)
          .get(`/api/v1/courses/${archived.id}`)
          .set('Authorization', bearer('student'))
      ).status,
    ).toBe(200)
  })
  it('runs authoring, reorder, moderation, enrollment, learning and archive end to end', async () => {
    const row = await fixtureCourse('Journey', 'DRAFT')
    const base = `/api/v1/courses/${row.id}`
    const owner = bearer('owner'),
      student = bearer('student'),
      admin = bearer('admin'),
      other = bearer('other')
    const post = (url: string, token: string, body: object = {}) =>
      request(app).post(url).set('Authorization', token).send(body)
    const patch = (url: string, token: string, body: object) =>
      request(app).patch(url).set('Authorization', token).send(body)
    const get = (url: string, token: string) => request(app).get(url).set('Authorization', token)
    expect((await post(`${base}/submit`, owner)).status).toBe(409)
    expect((await post(`${base}/chapters`, other, { title: 'Forbidden' })).status).toBe(404)
    const first = await post(`${base}/chapters`, owner, { title: 'Chương 1' })
    const second = await post(`${base}/chapters`, owner, { title: 'Chương 2' })
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    const firstId: string = first.body.data.id,
      secondId: string = second.body.data.id
    expect((await patch(`${base}/chapters/reorder`, owner, { orderedIds: [firstId] })).status).toBe(
      409,
    )
    expect(
      (await patch(`${base}/chapters/reorder`, owner, { orderedIds: [secondId, firstId] })).status,
    ).toBe(204)
    const lessonBase = `/api/v1/chapters/${firstId}/lessons`
    expect(
      (await post(lessonBase, owner, { title: 'Bad', videoUrl: 'javascript:alert(1)' })).status,
    ).toBe(400)
    const lessonOne = await post(lessonBase, owner, {
      title: 'Bài 1',
      markdown: '# Học React',
      videoUrl: 'https://example.test/video',
    })
    const lessonTwo = await post(lessonBase, owner, { title: 'Bài 2' })
    expect(lessonOne.status).toBe(201)
    expect(lessonTwo.status).toBe(201)
    const one: string = lessonOne.body.data.id,
      two: string = lessonTwo.body.data.id
    expect((await patch(`${lessonBase}/reorder`, owner, { orderedIds: [two, one] })).status).toBe(
      204,
    )
    expect(
      (await get(`${base}/content`, owner)).body.data.chapters.map((ch: { id: string }) => ch.id),
    ).toEqual([secondId, firstId])
    expect((await get(`/api/v1/lessons/${one}`, student)).status).toBe(404)
    expect((await get(`/api/v1/lessons/${one}`, admin)).status).toBe(404)
    expect((await post(`${base}/submit`, owner)).status).toBe(200)
    expect((await patch(`/api/v1/lessons/${one}`, owner, { title: 'Locked' })).status).toBe(409)
    expect((await post(`${base}/enroll`, student)).status).toBe(404)
    expect((await get(`/api/v1/lessons/${one}`, admin)).status).toBe(200)
    const moderation = `/api/v1/admin/courses/${row.id}/status`
    const moderate = async (token: string, body: object) => {
      const current = await database().course.findUniqueOrThrow({
        where: { id: row.id },
        select: { updatedAt: true },
      })
      return patch(moderation, token, {
        expectedUpdatedAt: current.updatedAt.toISOString(),
        ...body,
      })
    }
    expect((await moderate(student, { status: 'PUBLISHED', reason: 'Forbidden' })).status).toBe(403)
    expect((await moderate(admin, { status: 'PUBLISHED', reason: ' ' })).status).toBe(400)
    expect((await moderate(admin, { status: 'REJECTED', reason: 'Cần sửa' })).status).toBe(200)
    expect((await request(app).get(base)).status).toBe(404)
    expect((await post(`${base}/reopen-draft`, owner)).status).toBe(200)
    expect((await patch(`/api/v1/lessons/${one}`, owner, { markdown: '# Đã sửa' })).status).toBe(
      200,
    )
    expect((await post(`${base}/submit`, owner)).status).toBe(200)
    expect((await moderate(admin, { status: 'PUBLISHED', reason: 'Đạt yêu cầu' })).status).toBe(200)
    expect((await moderate(admin, { status: 'PUBLISHED', reason: 'Duplicate' })).status).toBe(409)
    const audit = await get(`/api/v1/admin/course-audit-logs?courseId=${row.id}`, admin)
    expect(audit.status).toBe(200)
    expect(audit.body.data.pagination.total).toBe(2)
    expect(
      audit.body.data.items.map((event: { afterStatus: string }) => event.afterStatus).sort(),
    ).toEqual(['PUBLISHED', 'REJECTED'])
    expect((await get('/api/v1/admin/course-audit-logs', student)).status).toBe(403)
    expect((await request(app).get(base)).status).toBe(200)
    expect((await get(`/api/v1/lessons/${one}`, student)).status).toBe(404)
    expect((await post(`${base}/enroll`, admin)).status).toBe(403)
    expect((await post(`${base}/enroll`, owner)).status).toBe(409)
    const enrolled = await post(`${base}/enroll`, student)
    expect(enrolled.status).toBe(200)
    expect((await post(`${base}/enroll`, student)).body.data.id).toBe(enrolled.body.data.id)
    expect(
      await database().enrollment.count({
        where: { courseId: row.id, userId: person('student').id },
      }),
    ).toBe(1)
    expect((await get(`${base}/enrollment`, student)).body.data.id).toBe(enrolled.body.data.id)
    expect((await get(`${base}/enrollment`, other)).body.data).toBeNull()
    expect((await get(`/api/v1/lessons/${one}`, student)).body.data.markdown).toBe('# Đã sửa')
    expect((await get(`/api/v1/lessons/${one}`, other)).status).toBe(404)
    const progress = `/api/v1/lessons/${one}/progress`
    expect((await patch(progress, other, { completed: true })).status).toBe(404)
    expect((await patch(progress, student, { completed: true })).body.data.progress).toBe(50)
    expect((await patch(progress, student, { completed: true })).body.data.progress).toBe(50)
    expect(
      await database().lessonProgress.count({
        where: { lessonId: one, enrollmentId: enrolled.body.data.id },
      }),
    ).toBe(1)
    expect((await patch(progress, student, { completed: false })).body.data.progress).toBe(0)
    expect((await patch(progress, student, { completed: false })).body.data.progress).toBe(0)
    expect((await patch(progress, student, { completed: true })).body.data.progress).toBe(50)
    const students = await get(`${base}/students/progress`, owner)
    expect(students.body.data.items[0]).toMatchObject({ completed: 1, total: 2, progress: 50 })
    expect(students.body.data.items[0].user).not.toHaveProperty('email')
    expect((await get(`${base}/students/progress`, other)).status).toBe(404)
    const unrelated = await fixtureCourse('Other course', 'PUBLISHED')
    const foreign = await database().chapter.create({
      data: {
        courseId: unrelated.id,
        title: 'Foreign',
        sortOrder: 1,
        lessons: { create: { title: 'Foreign lesson', sortOrder: 1 } },
      },
      include: { lessons: true },
    })
    expect(
      (
        await patch(`/api/v1/lessons/${foreign.lessons[0]?.id}/progress`, student, {
          completed: true,
        })
      ).status,
    ).toBe(404)
    expect((await post(`${base}/reopen-draft`, owner)).status).toBe(200)
    expect((await get(`/api/v1/lessons/${one}`, student)).status).toBe(404)
    expect(
      (await request(app).delete(`/api/v1/lessons/${one}`).set('Authorization', owner)).status,
    ).toBe(409)
    expect(
      (await request(app).delete(`/api/v1/chapters/${firstId}`).set('Authorization', owner)).status,
    ).toBe(409)
    expect((await post(`${base}/submit`, owner)).status).toBe(200)
    expect((await moderate(admin, { status: 'PUBLISHED', reason: 'Duyệt lại' })).status).toBe(200)
    expect((await get(`${base}/content`, student)).body.data.progress).toBe(50)
    expect((await post(`${base}/archive`, owner)).status).toBe(200)
    expect((await request(app).get(base)).status).toBe(404)
    expect((await post(`${base}/enroll`, other)).status).toBe(404)
    expect((await get(`/api/v1/lessons/${one}`, student)).status).toBe(200)
    expect((await get('/api/v1/enrollments/me', student)).body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          course: expect.objectContaining({ id: row.id, status: 'ARCHIVED' }),
          progress: 50,
          available: true,
        }),
      ]),
    )
  }, 45000)
  it('preserves prior course state if an audit insert violates the database constraint', async () => {
    const row = await fixtureCourse('Rollback', 'PENDING')
    const client = database()
    await expect(
      client.$transaction(async (tx) => {
        await tx.course.update({ where: { id: row.id }, data: { status: 'PUBLISHED' } })
        await tx.courseModerationLog.create({
          data: {
            actorId: person('admin').id,
            actorRole: 'ADMIN',
            courseId: row.id,
            courseTitle: row.title,
            beforeStatus: 'DRAFT',
            afterStatus: 'PUBLISHED',
            reason: 'Invalid transition',
          },
        })
      }),
    ).rejects.toThrow()
    expect((await client.course.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      'PENDING',
    )
    expect(await client.courseModerationLog.count({ where: { courseId: row.id } })).toBe(0)
  })
  it('keeps concurrent duplicate enrollment idempotent', async () => {
    const row = await fixtureCourse('Concurrent enrollment', 'PUBLISHED')
    const url = `/api/v1/courses/${row.id}/enroll`
    const calls = await Promise.all(
      [1, 2].map(() => request(app).post(url).set('Authorization', bearer('other'))),
    )
    expect(calls.map((call) => call.status)).toEqual([200, 200])
    expect(calls[0]?.body.data.id).toBe(calls[1]?.body.data.id)
    expect(
      await database().enrollment.count({
        where: { courseId: row.id, userId: person('other').id },
      }),
    ).toBe(1)
  })

  it('enforces instructor/admin archive and restore policy, audits lifecycle events, and preserves learning history', async () => {
    const row = await fixtureCourse('Lifecycle restore', 'PUBLISHED')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    const lesson = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Lesson', markdown: '# Content', sortOrder: 1 },
    })
    const enrollment = await database().enrollment.create({
      data: { userId: person('student').id, courseId: row.id },
    })
    await database().lessonProgress.create({
      data: { enrollmentId: enrollment.id, lessonId: lesson.id },
    })
    const base = `/api/v1/courses/${row.id}`
    const post = (url: string, name: string, body: object = {}) =>
      request(app).post(url).set('Authorization', bearer(name)).send(body)
    const get = (url: string, name: string) =>
      request(app).get(url).set('Authorization', bearer(name))
    expect(
      (await post(`${base}/archive`, 'owner', { reason: 'Tạm dừng cập nhật nội dung' })).status,
    ).toBe(200)
    expect((await get(`/api/v1/lessons/${lesson.id}`, 'student')).status).toBe(200)
    expect((await post(`${base}/restore`, 'other', { reason: 'Không có quyền' })).status).toBe(404)
    const restored = await post(`${base}/restore`, 'owner', { reason: 'Tiếp tục biên soạn' })
    expect(restored.status).toBe(200)
    expect(restored.body.data.status).toBe('DRAFT')
    expect((await get(`/api/v1/lessons/${lesson.id}`, 'student')).status).toBe(404)
    expect(await database().enrollment.count({ where: { id: enrollment.id } })).toBe(1)
    expect(
      await database().lessonProgress.count({
        where: { enrollmentId: enrollment.id, lessonId: lesson.id },
      }),
    ).toBe(1)
    const audit = await get(`/api/v1/admin/course-audit-logs?courseId=${row.id}`, 'admin')
    expect(audit.status).toBe(200)
    expect(audit.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: person('owner').id,
          actorRole: 'INSTRUCTOR',
          actorDisplayName: 'M2B owner',
          beforeStatus: 'PUBLISHED',
          afterStatus: 'ARCHIVED',
        }),
        expect.objectContaining({
          actorId: person('owner').id,
          actorRole: 'INSTRUCTOR',
          beforeStatus: 'ARCHIVED',
          afterStatus: 'DRAFT',
        }),
      ]),
    )
  })

  it('allows Admin to archive pending/published courses and restore any archived course', async () => {
    const pending = await fixtureCourse('Admin archive pending', 'PENDING')
    const published = await fixtureCourse('Admin archive published', 'PUBLISHED')
    const post = (url: string, name: string, body: object = {}) =>
      request(app).post(url).set('Authorization', bearer(name)).send(body)
    expect(
      (
        await post(`/api/v1/admin/courses/${pending.id}/archive`, 'admin', {
          reason: 'Nội dung cần rà soát lại',
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await post(`/api/v1/admin/courses/${published.id}/archive`, 'admin', {
          reason: 'Ngừng cung cấp khóa học',
        })
      ).status,
    ).toBe(200)
    expect(
      (await post(`/api/v1/courses/${pending.id}/restore`, 'owner', { reason: 'Khôi phục' }))
        .status,
    ).toBe(409)
    const restored = await post(`/api/v1/admin/courses/${pending.id}/restore`, 'admin', {
      reason: 'Đưa về bản nháp để chỉnh sửa',
    })
    expect(restored.status).toBe(200)
    expect(restored.body.data.status).toBe('DRAFT')
    const audit = await request(app)
      .get(`/api/v1/admin/course-audit-logs?courseId=${pending.id}`)
      .set('Authorization', bearer('admin'))
    expect(audit.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorRole: 'ADMIN',
          beforeStatus: 'PENDING',
          afterStatus: 'ARCHIVED',
        }),
        expect.objectContaining({
          actorRole: 'ADMIN',
          beforeStatus: 'ARCHIVED',
          afterStatus: 'DRAFT',
        }),
      ]),
    )
    expect(
      (
        await post(`/api/v1/admin/courses/${published.id}/restore`, 'admin', {
          reason: 'Khôi phục kiểm thử',
        })
      ).body.data.status,
    ).toBe('DRAFT')
  })

  it('returns exact course lifecycle counts to Admin only', async () => {
    const admin = bearer('admin')
    const before = await request(app)
      .get('/api/v1/admin/course-analytics')
      .set('Authorization', admin)
    expect(before.status).toBe(200)
    for (const status of ['DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED', 'ARCHIVED'] as const)
      await fixtureCourse(`Analytics ${status}`, status)
    const after = await request(app)
      .get('/api/v1/admin/course-analytics')
      .set('Authorization', admin)
    expect(after.status).toBe(200)
    expect(after.body.data.total).toBe(before.body.data.total + 5)
    expect(after.body.data.draft).toBe(before.body.data.draft + 1)
    expect(after.body.data.pending).toBe(before.body.data.pending + 1)
    expect(after.body.data.published).toBe(before.body.data.published + 1)
    expect(after.body.data.rejected).toBe(before.body.data.rejected + 1)
    expect(after.body.data.archived).toBe(before.body.data.archived + 1)
    expect(
      (
        await request(app)
          .get('/api/v1/admin/course-analytics')
          .set('Authorization', bearer('student'))
      ).status,
    ).toBe(403)
  })

  it('requires Admin to restore a legacy archive without recorded provenance', async () => {
    const row = await fixtureCourse('Legacy archive without audit', 'ARCHIVED')
    const base = `/api/v1/courses/${row.id}`
    const adminBase = `/api/v1/admin/courses/${row.id}`
    const get = (url: string, name: string) =>
      request(app).get(url).set('Authorization', bearer(name))
    const post = (url: string, name: string, body: object = {}) =>
      request(app).post(url).set('Authorization', bearer(name)).send(body)
    expect(await database().courseModerationLog.count({ where: { courseId: row.id } })).toBe(0)
    const outline = await get(`${base}/content`, 'owner')
    expect(outline.status).toBe(200)
    expect(outline.body.data.canRestore).toBe(false)
    expect((await post(`${base}/restore`, 'owner')).status).toBe(409)
    expect((await database().course.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      'ARCHIVED',
    )
    expect(await database().courseModerationLog.count({ where: { courseId: row.id } })).toBe(0)
    const restored = await post(`${adminBase}/restore`, 'admin', {
      reason: 'Restore legacy archive',
    })
    expect(restored.status).toBe(200)
    expect(restored.body.data.id).toBe(row.id)
    expect(restored.body.data.status).toBe('DRAFT')
    const logs = await database().courseModerationLog.findMany({ where: { courseId: row.id } })
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      actorId: person('admin').id,
      actorRole: 'ADMIN',
      beforeStatus: 'ARCHIVED',
      afterStatus: 'DRAFT',
    })
  })

  it('does not use an older instructor archive to authorize restore after an Admin archive from PENDING', async () => {
    const row = await fixtureCourse('Latest archive provenance', 'PUBLISHED')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Lesson', markdown: '# Content', sortOrder: 1 },
    })
    const base = `/api/v1/courses/${row.id}`
    const adminBase = `/api/v1/admin/courses/${row.id}`
    const get = (url: string, name: string) =>
      request(app).get(url).set('Authorization', bearer(name))
    const post = (url: string, name: string, body: object = {}) =>
      request(app).post(url).set('Authorization', bearer(name)).send(body)
    expect((await post(`${base}/archive`, 'owner')).status).toBe(200)
    const ownOutline = await get(`${base}/content`, 'owner')
    expect(ownOutline.status).toBe(200)
    expect(ownOutline.body.data.canRestore).toBe(true)
    expect((await post(`${base}/restore`, 'owner')).status).toBe(200)
    expect((await post(`${base}/submit`, 'owner')).status).toBe(200)
    expect(
      (await post(`${adminBase}/archive`, 'admin', { reason: 'Review pending content' })).status,
    ).toBe(200)
    const adminArchivedOutline = await get(`${base}/content`, 'owner')
    expect(adminArchivedOutline.status).toBe(200)
    expect(adminArchivedOutline.body.data.canRestore).toBe(false)
    const count = await database().courseModerationLog.count({ where: { courseId: row.id } })
    expect((await post(`${base}/restore`, 'owner')).status).toBe(409)
    expect(await database().courseModerationLog.count({ where: { courseId: row.id } })).toBe(count)
    expect((await database().course.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      'ARCHIVED',
    )
    expect(
      (await post(`${adminBase}/restore`, 'admin', { reason: 'Review finished' })).status,
    ).toBe(200)
  })

  it('round-trips the Instructor archive and restore using the browser no-body request contract', async () => {
    const row = await fixtureCourse('Instructor browser lifecycle', 'PUBLISHED')
    const base = `/api/v1/courses/${row.id}`
    const post = (suffix: string) =>
      request(app).post(`${base}/${suffix}`).set('Authorization', bearer('owner'))
    expect((await post('archive')).status).toBe(200)
    const access = await request(app).get(`${base}/content`).set('Authorization', bearer('owner'))
    expect(access.status).toBe(200)
    expect(access.body.data.canRestore).toBe(true)
    const restored = await post('restore')
    expect(restored.status).toBe(200)
    expect(restored.body.data.status).toBe('DRAFT')
    const logs = await database().courseModerationLog.findMany({ where: { courseId: row.id } })
    expect(logs).toHaveLength(2)
    expect(logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actorId: person('owner').id,
          actorRole: 'INSTRUCTOR',
          beforeStatus: 'PUBLISHED',
          afterStatus: 'ARCHIVED',
        }),
        expect.objectContaining({
          actorId: person('owner').id,
          actorRole: 'INSTRUCTOR',
          beforeStatus: 'ARCHIVED',
          afterStatus: 'DRAFT',
        }),
      ]),
    )
  })

  it('never exposes pending unapproved content to previously enrolled learners after Admin archive', async () => {
    const row = await fixtureCourse('Pending archive access protection', 'PUBLISHED')
    const base = `/api/v1/courses/${row.id}`
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    const lesson = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Lesson', markdown: '# Approved', sortOrder: 1 },
    })
    const post = (path: string, name: string, body: object = {}) =>
      request(app).post(path).set('Authorization', bearer(name)).send(body)
    const get = (path: string) => request(app).get(path).set('Authorization', bearer('student'))
    expect((await post(`${base}/enroll`, 'student')).status).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/lessons/${lesson.id}/progress`)
          .set('Authorization', bearer('student'))
          .send({ completed: true })
      ).status,
    ).toBe(200)
    expect((await post(`${base}/reopen-draft`, 'owner')).status).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/lessons/${lesson.id}`)
          .set('Authorization', bearer('owner'))
          .send({ markdown: '# Unapproved revision' })
      ).status,
    ).toBe(200)
    expect((await post(`${base}/submit`, 'owner')).status).toBe(200)
    expect(
      (
        await post(`/api/v1/admin/courses/${row.id}/archive`, 'admin', {
          reason: 'Review pending revision',
        })
      ).status,
    ).toBe(200)
    expect((await get(base)).status).toBe(404)
    expect((await get(`${base}/content`)).status).toBe(404)
    expect((await get(`/api/v1/lessons/${lesson.id}`)).status).toBe(404)
    expect(
      (
        await request(app)
          .patch(`/api/v1/lessons/${lesson.id}/progress`)
          .set('Authorization', bearer('student'))
          .send({ completed: false })
      ).status,
    ).toBe(404)
    const list = await get('/api/v1/enrollments/me')
    expect(list.status).toBe(200)
    expect(list.body.data.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          course: expect.objectContaining({ id: row.id }),
          available: false,
          completed: 1,
        }),
      ]),
    )
    const enrollment = await database().enrollment.findUniqueOrThrow({
      where: { userId_courseId: { userId: person('student').id, courseId: row.id } },
    })
    expect(
      await database().lessonProgress.count({
        where: { enrollmentId: enrollment.id, lessonId: lesson.id },
      }),
    ).toBe(1)
  })

  it('deletes mistaken draft lessons despite enrollment, preserves progress and recomputes totals', async () => {
    const row = await fixtureCourse('Dependency-aware lesson deletion', 'DRAFT')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    const kept = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Completed lesson', sortOrder: 1 },
    })
    const mistake = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Mistaken lesson', sortOrder: 2 },
    })
    const enrollment = await database().enrollment.create({
      data: { courseId: row.id, userId: person('student').id },
    })
    const progress = await database().lessonProgress.create({
      data: { enrollmentId: enrollment.id, lessonId: kept.id },
    })
    const base = `/api/v1/courses/${row.id}`
    const get = (path: string, name: string) =>
      request(app).get(path).set('Authorization', bearer(name))
    const remove = (id: string, name: string) =>
      request(app).delete(`/api/v1/lessons/${id}`).set('Authorization', bearer(name))
    const outline = await get(`${base}/content`, 'owner')
    expect(outline.status).toBe(200)
    expect(outline.body.data.deletionPolicy).toEqual({
      blockedLessonIds: [kept.id],
      blockedChapterIds: [chapter.id],
    })
    expect((await get(`${base}/students/progress`, 'owner')).body.data.items[0]).toMatchObject({
      completed: 1,
      total: 2,
      progress: 50,
    })
    expect((await remove(mistake.id, 'other')).status).toBe(404)
    expect((await remove(mistake.id, 'student')).status).toBe(403)
    expect((await remove(kept.id, 'owner')).status).toBe(409)
    expect((await remove(mistake.id, 'owner')).status).toBe(204)
    expect(await database().lesson.findUnique({ where: { id: mistake.id } })).toBeNull()
    expect(
      await database().lessonProgress.findUnique({ where: { id: progress.id } }),
    ).not.toBeNull()
    expect(await database().enrollment.findUnique({ where: { id: enrollment.id } })).not.toBeNull()
    expect((await get(`${base}/students/progress`, 'owner')).body.data.items[0]).toMatchObject({
      completed: 1,
      total: 1,
      progress: 100,
    })
    expect(
      (await request(app).post(`${base}/submit`).set('Authorization', bearer('owner'))).status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/courses/${row.id}/status`)
          .set('Authorization', bearer('admin'))
          .send({
            status: 'PUBLISHED',
            reason: 'Re-review curriculum',
            expectedUpdatedAt: (
              await database().course.findUniqueOrThrow({ where: { id: row.id } })
            ).updatedAt.toISOString(),
          })
      ).status,
    ).toBe(200)
    const learner = await get(`${base}/content`, 'student')
    expect(learner.status).toBe(200)
    expect(learner.body.data).toMatchObject({ total: 1, progress: 100, completedIds: [kept.id] })
    expect(learner.body.data).not.toHaveProperty('deletionPolicy')
    expect((await remove(kept.id, 'owner')).status).toBe(409)
  })

  it('deletes empty and dependency-free chapters atomically, not chapters containing progress or attachments', async () => {
    const row = await fixtureCourse('Dependency-aware chapter deletion', 'DRAFT')
    const makeChapter = (sortOrder: number) =>
      database().chapter.create({
        data: { courseId: row.id, title: `Chapter ${sortOrder}`, sortOrder },
      })
    const empty = await makeChapter(1)
    const free = await makeChapter(2)
    const kept = await makeChapter(3)
    const attached = await makeChapter(4)
    const freeLesson = await database().lesson.create({
      data: { chapterId: free.id, title: 'Unused lesson', sortOrder: 1 },
    })
    const completed = await database().lesson.create({
      data: { chapterId: kept.id, title: 'Completed lesson', sortOrder: 1 },
    })
    const sibling = await database().lesson.create({
      data: { chapterId: kept.id, title: 'Sibling', sortOrder: 2 },
    })
    const attachment = await database().lesson.create({
      data: {
        chapterId: attached.id,
        title: 'Attached lesson',
        sortOrder: 1,
        attachmentKey: 'test-only-no-file',
      },
    })
    const enrollment = await database().enrollment.create({
      data: { courseId: row.id, userId: person('student').id },
    })
    await database().lessonProgress.create({
      data: { enrollmentId: enrollment.id, lessonId: completed.id },
    })
    const remove = (id: string, name: string) =>
      request(app).delete(`/api/v1/chapters/${id}`).set('Authorization', bearer(name))
    const outline = await request(app)
      .get(`/api/v1/courses/${row.id}/content`)
      .set('Authorization', bearer('owner'))
    expect(outline.body.data.deletionPolicy.blockedChapterIds).toEqual(
      expect.arrayContaining([kept.id, attached.id]),
    )
    expect(outline.body.data.deletionPolicy.blockedLessonIds).toEqual(
      expect.arrayContaining([completed.id, attachment.id]),
    )
    expect((await remove(free.id, 'other')).status).toBe(404)
    expect((await remove(kept.id, 'owner')).status).toBe(409)
    expect((await remove(attached.id, 'owner')).status).toBe(409)
    expect(
      (
        await request(app)
          .delete(`/api/v1/lessons/${attachment.id}`)
          .set('Authorization', bearer('owner'))
      ).status,
    ).toBe(409)
    expect(await database().lesson.count({ where: { chapterId: kept.id } })).toBe(2)
    expect(await database().lesson.findUnique({ where: { id: sibling.id } })).not.toBeNull()
    expect((await remove(empty.id, 'owner')).status).toBe(204)
    expect((await remove(free.id, 'owner')).status).toBe(204)
    expect(await database().chapter.findUnique({ where: { id: empty.id } })).toBeNull()
    expect(await database().chapter.findUnique({ where: { id: free.id } })).toBeNull()
    expect(await database().lesson.findUnique({ where: { id: freeLesson.id } })).toBeNull()
    expect(await database().lessonProgress.count({ where: { enrollmentId: enrollment.id } })).toBe(
      1,
    )
    expect(await database().enrollment.findUnique({ where: { id: enrollment.id } })).not.toBeNull()
    expect(
      (await request(app).delete(`/api/v1/courses/${row.id}`).set('Authorization', bearer('owner')))
        .status,
    ).toBe(409)
  })

  it('still allows deletion of an unused owned draft lesson with no enrollment', async () => {
    const row = await fixtureCourse('Unused draft lesson', 'DRAFT')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    const lesson = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Unused lesson', sortOrder: 1 },
    })
    expect(
      (
        await request(app)
          .delete(`/api/v1/lessons/${lesson.id}`)
          .set('Authorization', bearer('owner'))
      ).status,
    ).toBe(204)
    expect(await database().lesson.findUnique({ where: { id: lesson.id } })).toBeNull()
  })

  it('fails closed on ambiguous lifecycle audit timestamps', async () => {
    const row = await fixtureCourse('Ambiguous archive history', 'ARCHIVED')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    const lesson = await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Lesson', sortOrder: 1 },
    })
    await database().enrollment.create({ data: { courseId: row.id, userId: person('student').id } })
    const common = {
      courseId: row.id,
      courseTitle: row.title,
      createdAt: new Date(),
      reason: 'Ambiguous legacy fixture',
    }
    await database().courseModerationLog.createMany({
      data: [
        {
          ...common,
          actorId: person('owner').id,
          actorRole: 'INSTRUCTOR',
          beforeStatus: 'PUBLISHED',
          afterStatus: 'ARCHIVED',
        },
        {
          ...common,
          actorId: person('admin').id,
          actorRole: 'ADMIN',
          beforeStatus: 'PENDING',
          afterStatus: 'ARCHIVED',
        },
      ],
    })
    const base = `/api/v1/courses/${row.id}`
    const get = (path: string, name: string) =>
      request(app).get(path).set('Authorization', bearer(name))
    expect((await get(`${base}/content`, 'owner')).body.data.canRestore).toBe(false)
    expect(
      (await request(app).post(`${base}/restore`).set('Authorization', bearer('owner'))).status,
    ).toBe(409)
    expect((await get(base, 'student')).status).toBe(404)
    expect((await get(`/api/v1/lessons/${lesson.id}`, 'student')).status).toBe(404)
    expect(
      (
        await request(app)
          .post(`/api/v1/admin/courses/${row.id}/restore`)
          .set('Authorization', bearer('admin'))
          .send({ reason: 'Resolve ambiguous history' })
      ).status,
    ).toBe(200)
  })
  it('rejects a stale moderation revision after the course is resubmitted and permits only one decision', async () => {
    const row = await fixtureCourse('Stale review revision', 'DRAFT')
    const chapter = await database().chapter.create({
      data: { courseId: row.id, title: 'Chapter', sortOrder: 1 },
    })
    await database().lesson.create({
      data: { chapterId: chapter.id, title: 'Lesson', sortOrder: 1 },
    })
    const base = `/api/v1/courses/${row.id}`
    const post = (suffix: string) =>
      request(app).post(`${base}/${suffix}`).set('Authorization', bearer('owner'))
    const moderate = (body: object, who = 'admin') =>
      request(app)
        .patch(`/api/v1/admin/courses/${row.id}/status`)
        .set('Authorization', bearer(who))
        .send(body)
    const first = await post('submit')
    expect(first.status).toBe(200)
    const old = first.body.data.updatedAt as string
    expect((await moderate({ status: 'REJECTED', reason: 'Missing revision' })).status).toBe(400)
    expect(
      (
        await moderate({
          status: 'REJECTED',
          reason: 'Invalid revision',
          expectedUpdatedAt: 'invalid',
        })
      ).status,
    ).toBe(400)
    expect(
      (await moderate({ status: 'REJECTED', reason: 'First review', expectedUpdatedAt: old }))
        .status,
    ).toBe(200)
    expect((await post('reopen-draft')).status).toBe(200)
    const second = await post('submit')
    expect(second.status).toBe(200)
    const current = second.body.data.updatedAt as string
    expect(new Date(current).getTime()).toBeGreaterThan(new Date(old).getTime())
    expect(
      (await moderate({ status: 'PUBLISHED', reason: 'Old review', expectedUpdatedAt: old }))
        .status,
    ).toBe(409)
    expect((await database().course.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      'PENDING',
    )
    expect(await database().courseModerationLog.count({ where: { courseId: row.id } })).toBe(1)
    const responses = await Promise.all([
      moderate({ status: 'PUBLISHED', reason: 'Current review', expectedUpdatedAt: current }),
      moderate(
        { status: 'PUBLISHED', reason: 'Concurrent review', expectedUpdatedAt: current },
        'admin2',
      ),
    ])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
    expect(await database().courseModerationLog.count({ where: { courseId: row.id } })).toBe(2)
  })
  it('keeps partial percentages in 1–99 across learner and instructor endpoints', async () => {
    const course = await fixtureCourse('Progress boundaries', 'PUBLISHED')
    const db = database()
    const lessons = Array.from({ length: 201 }, (_, index) => ({
      id: randomUUID(),
      title: 'Lesson ' + (index + 1),
      sortOrder: index + 1,
    }))
    await db.chapter.create({
      data: {
        courseId: course.id,
        title: 'Chapter',
        sortOrder: 1,
        lessons: { createMany: { data: lessons } },
      },
    })
    const enrollment = await db.enrollment.create({
      data: { courseId: course.id, userId: person('student').id },
    })
    const base = '/api/v1/courses/' + course.id
    async function verify(progress: number, completed: number) {
      const student = bearer('student')
      const content = await request(app)
        .get(base + '/content')
        .set('Authorization', student)
        .expect(200)
      expect(content.body.data).toMatchObject({ total: 201, progress })
      expect(content.body.data.completedIds).toHaveLength(completed)
      const mine = await request(app)
        .get('/api/v1/enrollments/me')
        .set('Authorization', student)
        .expect(200)
      expect(mine.body.data.items).toContainEqual(
        expect.objectContaining({ id: enrollment.id, total: 201, completed, progress }),
      )
      const students = await request(app)
        .get(base + '/students/progress')
        .set('Authorization', bearer('owner'))
        .expect(200)
      expect(students.body.data.items[0]).toMatchObject({ total: 201, completed, progress })
    }
    const complete = async (index: number, progress: number) => {
      const result = await request(app)
        .patch('/api/v1/lessons/' + lessons[index]!.id + '/progress')
        .set('Authorization', bearer('student'))
        .send({ completed: true })
        .expect(200)
      expect(result.body.data).toMatchObject({
        completed: true,
        completedCount: index + 1,
        total: 201,
        progress,
      })
      await verify(progress, index + 1)
    }
    await complete(0, 1)
    await db.lessonProgress.createMany({
      data: lessons.slice(1, 199).map(({ id }) => ({ lessonId: id, enrollmentId: enrollment.id })),
    })
    await complete(199, 99)
    await complete(200, 100)
  }, 30000)
  registerLessonMoveTests({ database, person, bearer, fixtureCourse, secret })

  describe('learner overview', () => {
    const path = '/api/v1/enrollments/me/overview'
    const get = (name: string) => request(app).get(path).set('Authorization', bearer(name))
    const enroll = (name: string, courseId: string, enrolledAt = new Date()) =>
      database().enrollment.create({ data: { userId: person(name).id, courseId, enrolledAt } })

    it('requires a learner session and rejects client-supplied identity', async () => {
      await request(app).get(path).expect(401)
      await get('admin').expect(403)
      await get('reader')
        .query({ userId: person('student').id })
        .expect(400)
    })

    it('isolates learners, follows curriculum order, and recomputes after completion and undo', async () => {
      const db = database()
      const course = await fixtureCourse('Learning order', 'PUBLISHED')
      const chapter = async (sortOrder: number) =>
        db.chapter.create({
          data: { courseId: course.id, title: 'Chapter ' + sortOrder, sortOrder },
        })
      const second = await chapter(2)
      const first = await chapter(1)
      const ids = [randomUUID(), randomUUID(), randomUUID()]
      await db.lesson.createMany({
        data: [2, 1, 0].map((i) => ({
          id: ids[i]!,
          title: 'Lesson ' + i,
          markdown: 'private content',
          chapterId: i === 2 ? second.id : first.id,
          sortOrder: i === 2 ? 1 : i + 2,
        })),
      })
      const reader = await enroll('reader', course.id, new Date('2025-01-01'))
      await db.lessonProgress.create({
        data: { enrollmentId: reader.id, lessonId: ids[1]!, completedAt: new Date('2025-01-02') },
      })
      const mine = await get('reader').expect(200).expect('Cache-Control', 'no-store')
      expect(mine.body.data).toMatchObject({
        stats: { enrolled: 1, inProgress: 1, completedCourses: 0, completedLessons: 1 },
        courses: [{ id: course.id, progress: { completed: 1, total: 3, percent: 33 } }],
        nextLesson: { id: ids[0], courseId: course.id, chapterTitle: first.title },
        activity: [
          { lessonId: ids[1], at: '2025-01-02T00:00:00.000Z' },
          { lessonId: null, at: '2025-01-01T00:00:00.000Z' },
        ],
      })
      expect(mine.text).not.toContain('private content')
      expect(mine.text).not.toContain(reader.id)
      expect((await get('peer').expect(200)).body.data).toMatchObject({
        stats: { enrolled: 0, inProgress: 0, completedCourses: 0, completedLessons: 0 },
        courses: [],
        nextLesson: null,
        activity: [],
      })
      await enroll('peer', course.id)
      const update = (index: number, completed: boolean) =>
        request(app)
          .patch('/api/v1/lessons/' + ids[index] + '/progress')
          .set('Authorization', bearer('reader'))
          .send({ completed })
          .expect(200)
      await update(0, true)
      expect((await get('reader')).body.data.nextLesson.id).toBe(ids[2])
      await update(2, true)
      expect((await get('reader')).body.data).toMatchObject({
        stats: { inProgress: 0, completedCourses: 1, completedLessons: 3 },
        nextLesson: null,
      })
      await update(0, false)
      const undone = (await get('reader')).body.data
      expect(undone.nextLesson.id).toBe(ids[0])
      expect(undone.activity).toHaveLength(3)
      expect(undone.activity).not.toContainEqual(expect.objectContaining({ lessonId: ids[0] }))
      expect((await get('peer')).body.data).toMatchObject({
        stats: { enrolled: 1, inProgress: 0, completedCourses: 0, completedLessons: 0 },
        courses: [{ progress: { percent: 0 } }],
        nextLesson: { id: ids[0] },
        activity: [{ lessonId: null }],
      })
    })

    it('ranks active courses by completion time and ignores progress outside its curriculum', async () => {
      const db = database()
      const setup = async (
        status: 'ARCHIVED' | 'PUBLISHED',
        enrolled: string,
        completed: string,
      ) => {
        const course = await fixtureCourse(status, status)
        const chapter = await db.chapter.create({
          data: { courseId: course.id, title: 'Chapter', sortOrder: 1 },
        })
        const enrollment = await enroll('active', course.id, new Date(enrolled))
        const [first, next] = [randomUUID(), randomUUID()]
        await db.lesson.createMany({
          data: [
            { id: first, chapterId: chapter.id, title: 'First', sortOrder: 1 },
            { id: next, chapterId: chapter.id, title: 'Next', sortOrder: 2 },
          ],
        })
        await db.lessonProgress.create({
          data: { enrollmentId: enrollment.id, lessonId: first, completedAt: new Date(completed) },
        })
        return { enrollmentId: enrollment.id, courseId: course.id, next }
      }
      const latest = await setup('ARCHIVED', '2025-01-01', '2025-03-01')
      const other = await setup('PUBLISHED', '2025-02-01', '2025-02-02')
      // The two independent FKs do not on their own ensure membership in the same course.
      await db.lessonProgress.create({
        data: { enrollmentId: other.enrollmentId, lessonId: latest.next },
      })
      const { data } = (await get('active').expect(200)).body
      expect(data.stats).toMatchObject({ inProgress: 2, completedLessons: 2 })
      expect(data.nextLesson).toMatchObject({ courseId: latest.courseId, id: latest.next })
      expect(data.activity[0].courseId).toBe(latest.courseId)
      expect(data.activity).toHaveLength(4)
    })

    it('covers all pages and withholds inaccessible lessons, counts and activity after archive', async () => {
      const db = database()
      const course = await fixtureCourse('Archived', 'ARCHIVED')
      const chapter = await db.chapter.create({
        data: { courseId: course.id, title: 'Hidden chapter', sortOrder: 1 },
      })
      const id = randomUUID()
      await db.lesson.createMany({
        data: [
          { chapterId: chapter.id, title: 'Hidden A', sortOrder: 1, id },
          { chapterId: chapter.id, title: 'Hidden B', sortOrder: 2 },
        ],
      })
      const row = await enroll('returning', course.id, new Date('2025-02-01'))
      await db.lessonProgress.create({ data: { enrollmentId: row.id, lessonId: id } })
      await db.courseModerationLog.create({
        data: {
          actorId: person('admin').id,
          actorRole: 'ADMIN',
          courseId: course.id,
          courseTitle: course.title,
          beforeStatus: 'PENDING',
          afterStatus: 'ARCHIVED',
          reason: 'Test',
        },
      })
      const blocked = await get('returning').expect(200)
      expect(blocked.body.data).toMatchObject({
        stats: {
          enrolled: 1,
          unavailable: 1,
          inProgress: 0,
          completedCourses: 0,
          completedLessons: 0,
        },
        courses: [{ id: course.id, progress: null }],
        nextLesson: null,
        activity: [],
      })
      expect(blocked.text).not.toContain('Hidden')
      const more = Array.from({ length: 21 }, (_, i) => ({
        ...input,
        id: randomUUID(),
        title: marker + ' More ' + i,
        instructorId: person('owner').id,
        status: 'PUBLISHED' as const,
      }))
      await db.course.createMany({ data: more })
      await db.enrollment.createMany({
        data: more.map(({ id }) => ({
          courseId: id,
          userId: person('returning').id,
          enrolledAt: new Date('2025-03-01'),
        })),
      })
      const empty = (await get('returning')).body.data
      expect(empty.courses[0].progress).toEqual({ completed: 0, total: 0, percent: 0 })
      expect(empty.nextLesson).toBeNull()
      const fresh = await db.chapter.create({
        data: { courseId: more[0]!.id, sortOrder: 1, title: 'Start here' },
      })
      await db.lesson.create({ data: { chapterId: fresh.id, title: 'New', sortOrder: 1 } })
      expect((await get('returning')).body.data.nextLesson.courseId).toBe(more[0]!.id)
      await db.course.update({ where: { id: course.id }, data: { status: 'PUBLISHED' } })
      const restored = (await get('returning').expect(200)).body.data
      expect(restored.stats).toEqual({
        enrolled: 22,
        unavailable: 0,
        inProgress: 1,
        completedCourses: 0,
        completedLessons: 1,
      })
      expect(restored.nextLesson).toMatchObject({ courseId: course.id, title: 'Hidden B' })
      expect(restored.courses).toHaveLength(3)
      expect(restored.activity).toHaveLength(5)
      expect(restored.activity[0].lessonId).toBe(id)
    })
  })
})
