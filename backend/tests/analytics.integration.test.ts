import { recommendationTests } from './recommendations.integration.js'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDatabase, type Database } from '../src/database/client.js'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { Prisma, type CourseStatus } from '../src/generated/prisma/client.js'
import { createAnalyticsRouter } from '../src/modules/analytics/analytics.routes.js'
import { progressSql, activitySql } from '../src/modules/analytics/analytics.service.js'
import { topicCountsSql } from '../src/modules/analytics/topics.service.js'
import { topicStatsSchema } from '../src/modules/analytics/topics.schemas.js'
import { quizTotalsSql } from '../src/modules/analytics/quiz-totals.js'
import { overviewSchema } from '../src/modules/analytics/analytics.schemas.js'
import { canLearnCourse } from '../src/modules/course/course.service.js'
import { attemptService } from '../src/modules/quiz/attempt.service.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'

let db: Database, peer: Database, owner: AuthIdentity
const users: string[] = []
const actors = new Map<string, AuthIdentity>()
const verify = async (key: string) => actors.get(key) ?? null
const time = Date.parse('2031-02-08T08:09:10.321Z')
const day = 86400000
const at = (ago = 0) => new Date(time - ago)
const url = '/api/v1/analytics/overview'
const app = (client = db, clock = () => time) =>
  createApp(readEnv({ NODE_ENV: 'test' }), {
    analyticsRouter: createAnalyticsRouter(client, verify, clock),
  })
const get = (query = '', user = 'owner', server = app()) =>
  request(server)
    .get(url + query)
    .set('Authorization', 'Bearer ' + user)
const overview = async (query = '', user = 'owner') => {
  const res = await get(query, user).expect(200).expect('Cache-Control', 'private, no-store')
  expect(res.text).not.toMatch(
    /ownerId|userId|session|snapshot|prompt|correctIndex|selectedIndex|explanation|isCorrect|secret|front|back|token|activeSeconds":0/i,
  )
  return overviewSchema.parse(res.body.data)
}
const topicUrl = '/api/v1/analytics/topics'
const getTopics = (q = '', user = 'owner', server = app()) =>
  request(server)
    .get(topicUrl + q)
    .set('Authorization', 'Bearer ' + user)
const topics = async (q = '', user = 'owner') => {
  const res = await getTopics(q, user).expect(200).expect('Cache-Control', 'private, no-store')
  expect(res.text).not.toMatch(
    /ownerId|userId|session|snapshot|prompt|correctIndex|selectedIndex|explanation|isCorrect|secret|token|options|email|url/i,
  )
  return topicStatsSchema.parse(res.body.data)
}
const other = () => actors.get('foreign')!.id
const topic = async (ownerId = owner.id) =>
  db.topic.create({ data: { ownerId, label: 'JavaScript', normalizedName: randomUUID() } })
const pathData = (ownerId: string, title: string, createdAt = at()) => ({
  ownerId,
  title,
  createdAt,
  level: 'BEGINNER' as const,
  goal: 'Private',
  minutesPerDay: 30,
  targetDays: 10,
})
const path = async (n = 0, done = 0, createdAt = at(), ownerId = owner.id) => {
  const { id: topicId } = await topic(ownerId)
  return db.learningPath.create({
    data: {
      ...pathData(ownerId, 'Lộ trình ' + n, createdAt),
      items: {
        create: Array.from({ length: n }, (_, sortOrder) => ({
          topicId,
          sortOrder,
          title: 'Item',
          status: sortOrder < done ? ('COMPLETED' as const) : ('NOT_STARTED' as const),
        })),
      },
    },
  })
}
async function course(status: CourseStatus, n: number, done: number, enroll = true) {
  const row = await db.course.create({
    data: {
      title: status,
      level: 'BEGINNER',
      category: 'Code',
      instructorId: other(),
      status,
      chapters: {
        create: {
          title: 'Intro',
          sortOrder: 0,
          lessons: {
            create: Array.from({ length: n }, (_, sortOrder) => ({
              sortOrder,
              title: 'Lesson ' + sortOrder,
            })),
          },
        },
      },
    },
    include: { chapters: { include: { lessons: true } } },
  })
  const lessons = row.chapters[0]!.lessons
  const enrollmentId = randomUUID()
  if (enroll)
    await db.enrollment.create({
      data: {
        id: enrollmentId,
        userId: owner.id,
        courseId: row.id,
        enrolledAt: at(5 * day),
        progress: {
          create: lessons.slice(0, done).map((l) => ({ lessonId: l.id, completedAt: at(day) })),
        },
      },
    })
  return { id: row.id, status, enrollmentId, lessons }
}
async function quiz(choices: (number | null)[] = [0, 0, 2, null], ids?: string[]) {
  const topicId = ids ? ids[0]! : (await topic()).id
  const source = await db.quiz.create({
    data: {
      ownerId: owner.id,
      title: 'Bài gốc 🧠',
      difficulty: 'BEGINNER',
      questions: {
        create: choices.map((_, sortOrder) => ({
          topicId: ids?.[sortOrder] ?? topicId,
          sortOrder,
          prompt: 'Câu ' + sortOrder,
          optionsJson: ['A', 'B', 'C', 'D'],
          correctIndex: sortOrder % 4,
          explanation: 'Secret',
        })),
      },
    },
  })
  const service = attemptService(db)
  const start = await service.start(owner, source.id, randomUUID())
  const result = await service.submit(owner, start.id, {
    answers: start.questions.map((q, i) => ({
      questionKey: q.questionKey,
      selectedIndex: choices[i]!,
    })),
  })
  await db.quizAttempt.update({ where: { id: result.id }, data: { submittedAt: at(100) } })
  return { service, source, id: start.id, result }
}
const card = async (ownerId = owner.id, topicOwner = ownerId, dueAt = at()) => {
  const { id: topicId } = await topic(topicOwner)
  return db.flashcard.create({
    data: {
      topic: { connect: { id: topicId } },
      dueAt,
      front: 'secret',
      back: 'secret',
      deck: { create: { title: 'Thẻ học', ownerId } },
    },
  })
}
const review = (flashcardId: string, reviewedAt: Date) =>
  db.flashcardReview.create({
    data: { flashcardId, requestKey: randomUUID(), reviewedAt, nextDueAt: at(), rating: 'GOOD' },
  })

const fixture = () => ({ db, peer, owner, other, app, at, time, quiz, topics })
export type AnalyticsFixture = ReturnType<typeof fixture>
async function rejectRecommendations() {
  const res = await request(app())
    .get('/api/v1/analytics/recommendations')
    .set('Authorization', 'Bearer owner')
    .expect(409)
    .expect('Cache-Control', 'private, no-store')
  expect(res.body.error.code).toBe('INVALID_ATTEMPT')
  expect(res.text).not.toMatch(/secret|prompt|weakTopics|snapshot|item|title/i)
}

describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')('T20 • PostgreSQL analytics', () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL ?? '')
    if (
      process.env.NODE_ENV !== 'test' ||
      !['postgresql:', 'postgres:'].includes(u.protocol) ||
      u.host !== '127.0.0.1:5434' ||
      u.pathname !== '/brainspace_test' ||
      u.username !== 'brainspace_app' ||
      u.search ||
      u.hash
    )
      throw Error('Test DB required')
    db = createDatabase(u.href)
    peer = createDatabase(u.href)
    for (const client of [db, peer])
      expect(
        await client.$queryRaw`SELECT current_database() AS db,current_user AS role,EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector') AS vector`,
      ).toEqual([{ db: 'brainspace_test', role: 'brainspace_app', vector: true }])
    for (const [key, role] of [
      ['owner', 'STUDENT'],
      ['foreign', 'INSTRUCTOR'],
      ['admin', 'ADMIN'],
    ] as const) {
      const { id } = await db.user.create({
        data: {
          role,
          email: randomUUID() + '@example.test',
          passwordHash: 'unused',
          displayName: 'Test',
          emailVerifiedAt: new Date(),
        },
      })
      users.push(id)
      const session = await db.session.create({
        data: {
          userId: id,
          refreshHash: randomUUID(),
          expiresAt: new Date(Date.now() + 3600000),
        },
      })
      actors.set(key, { id, role, sessionId: session.id })
    }
    owner = actors.get('owner')!
  })

  afterEach(async () => {
    if (!owner) return
    const ids = { in: users }
    await db.$transaction([
      db.user.update({
        where: { id: owner.id },
        data: { role: 'STUDENT', status: 'ACTIVE', emailVerifiedAt: new Date() },
      }),
      db.session.update({
        where: { id: owner.sessionId },
        data: { revokedAt: null, expiresAt: new Date(Date.now() + 3600000) },
      }),
      db.courseModerationLog.deleteMany({ where: { actorId: ids } }),
      db.enrollment.deleteMany({ where: { userId: ids } }),
      db.course.deleteMany({ where: { instructorId: ids } }),
      db.learningPath.deleteMany({ where: { ownerId: ids } }),
      db.quizAttempt.deleteMany({ where: { userId: ids } }),
      db.quiz.deleteMany({ where: { ownerId: ids } }),
      db.flashcardDeck.deleteMany({ where: { ownerId: ids } }),
      db.document.deleteMany({ where: { ownerId: ids } }),
      db.topic.deleteMany({ where: { ownerId: ids } }),
    ])
  })
  afterAll(async () => {
    try {
      if (users.length) await db.user.deleteMany({ where: { id: { in: users } } })
    } finally {
      await Promise.all([db?.$disconnect(), peer?.$disconnect()])
    }
  })
  describe('T21 • ANA-03 recommendations', () => recommendationTests(fixture))
  it('BE-01 distinguishes empty metrics, unavailable time and an empty feed', async () => {
    expect(await overview()).toEqual({
      asOf: at().toISOString(),
      days: 7,
      activityFrom: at(7 * day).toISOString(),
      learningPaths: {
        totalPaths: 0,
        completedPaths: 0,
        completedItems: 0,
        totalItems: 0,
        progressPercent: 0,
      },
      courses: {
        totalEnrollments: 0,
        accessibleEnrollments: 0,
        unavailableEnrollments: 0,
        completedLessons: 0,
        totalLessons: 0,
        progressPercent: 0,
      },
      quizzes: {
        submittedAttempts: 0,
        correctAnswers: 0,
        answeredQuestions: 0,
        totalQuestions: 0,
        unansweredQuestions: 0,
        accuracyPercent: null,
      },
      flashcards: { totalCards: 0, dueCards: 0 },
      studyTime: { activeSeconds: null, status: 'UNAVAILABLE' },
      activity: { items: [], hasMore: false },
    })
  })
  it('BE-02/09 counts items, not path percentages, and ignores changes to updatedAt', async () => {
    await path(1, 1)
    const p = await path(9, 1, at(31 * day))
    await path()
    const { id: topicId } = await topic(other())
    await db.learningPathItem.create({
      data: { pathId: p.id, title: 'Hidden', sortOrder: 11, status: 'COMPLETED', topicId },
    })
    await db.learningPathItem.updateMany({
      where: { pathId: p.id, sortOrder: 2 },
      data: { status: 'IN_PROGRESS', sortOrder: 10, updatedAt: at() },
    })
    await db.learningPath.update({
      where: { id: p.id },
      data: { title: 'Changed', updatedAt: at() },
    })
    const result = await overview()
    expect(result.learningPaths).toEqual({
      totalPaths: 3,
      completedPaths: 1,
      completedItems: 2,
      totalItems: 10,
      progressPercent: 20,
    })
    expect(result.activity.items).toHaveLength(2)
    expect(result.activity.items.every((i) => i.type === 'PATH_CREATED' && i.id !== p.id)).toBe(
      true,
    )
  })
  it('BE-03/09 matches course policy across archives, ties, inaccessible courses, undo and cross-course rows', async () => {
    const first = await course('PUBLISHED', 3, 1)
    const legacy = await course('ARCHIVED', 1, 1)
    await course('PUBLISHED', 0, 0)
    const archived = await course('ARCHIVED', 6, 3)
    const pending = await course('ARCHIVED', 2, 2)
    const tied = await course('ARCHIVED', 3, 3)
    const old = await course('ARCHIVED', 0, 0)
    const hidden = await Promise.all(
      (['DRAFT', 'PENDING', 'REJECTED'] as const).map((status) => course(status, 2, 1)),
    )
    await course('PUBLISHED', 6, 0, false)
    for (const [c, beforeStatus, afterStatus] of [
      [archived, 'PUBLISHED', 'ARCHIVED'],
      [pending, 'PENDING', 'ARCHIVED'],
      [tied, 'PUBLISHED', 'ARCHIVED'],
      [tied, 'PENDING', 'PUBLISHED'],
      [old, 'PENDING', 'PUBLISHED'],
    ] as const)
      await db.courseModerationLog.create({
        data: {
          courseId: c.id,
          actorId: other(),
          actorRole: 'INSTRUCTOR',
          courseTitle: 'Test',
          beforeStatus,
          afterStatus,
          reason: 'test',
          createdAt: at(),
        },
      })
    await db.lessonProgress.create({
      data: {
        enrollmentId: first.enrollmentId,
        lessonId: legacy.lessons[0]!.id,
        completedAt: at(),
      },
    })
    const result = await overview()
    expect(result.courses).toEqual({
      totalEnrollments: 10,
      accessibleEnrollments: 5,
      unavailableEnrollments: 5,
      totalLessons: 10,
      completedLessons: 5,
      progressPercent: 50,
    })
    expect(result.activity.items.filter((i) => i.type === 'LESSON_COMPLETED')).toHaveLength(5)
    for (const row of [first, legacy, archived, pending, tied, old, ...hidden])
      expect(
        result.activity.items.some((i) => i.type === 'COURSE_ENROLLED' && i.courseId === row.id),
      ).toBe(await canLearnCourse(db, row))
    expect((await overview('', 'foreign')).courses.totalEnrollments).toBe(0)
    await db.lessonProgress.deleteMany({ where: { enrollmentId: first.enrollmentId } })
    await db.course.update({ where: { id: archived.id }, data: { status: 'DRAFT' } })
    const after = await overview()
    expect(after.courses).toMatchObject({
      totalLessons: 4,
      completedLessons: 1,
      progressPercent: 25,
    })
    expect(after.activity.items.some((i) => 'courseId' in i && i.courseId === archived.id)).toBe(
      false,
    )
  })
  it('BE-04/05 computes 4/5 after a real retry, editing and deleting the original quiz', async () => {
    const { service, id, result, source } = await quiz()
    expect(result).toMatchObject({ score: 50 })
    await service.start(owner, source.id, randomUUID())
    const retry = await service.retry(owner, id, randomUUID())
    const answer = await service.submit(owner, retry.id, {
      answers: retry.questions.map(({ questionKey }, i) => ({
        questionKey,
        selectedIndex: i ? 3 : 1,
      })),
    })
    expect(answer).toMatchObject({ score: 100 })
    await db.quizAttempt.update({ where: { id: answer.id }, data: { submittedAt: at() } })
    await db.quiz.update({
      where: { id: source.id },
      data: {
        title: 'New title',
        questions: {
          updateMany: { where: { sortOrder: 1 }, data: { prompt: 'New', sortOrder: 5 } },
        },
      },
    })
    const before = await overview()
    expect(before.quizzes).toEqual({
      submittedAttempts: 2,
      totalQuestions: 6,
      answeredQuestions: 5,
      correctAnswers: 4,
      unansweredQuestions: 1,
      accuracyPercent: 80,
    })
    expect(before.activity.items.map((i) => [i.type, i.id, i.title])).toEqual(
      [answer.id, id].map((key) => ['QUIZ_SUBMITTED', key, 'Bài gốc 🧠']),
    )
    await db.quiz.delete({ where: { id: source.id } })
    expect(await overview()).toEqual(before)
    expect((await topics()).items).toMatchObject([
      { correctCount: 4, answeredCount: 5, accuracy: 80, classification: 'GOOD' },
    ])
    expect(
      (
        await db.quizAttempt.findMany({
          where: { id: { in: [id, answer.id] } },
          select: { score: true },
          orderBy: { score: 'asc' },
        })
      ).map((r) => r.score),
    ).toEqual([50, 100])
    expect((await overview('', 'foreign')).quizzes.accuracyPercent).toBeNull()
  })
  it('BE-04 distinguishes all blank from zero correct and ignores in-progress attempts', async () => {
    await quiz([null, null])
    expect((await overview()).quizzes).toMatchObject({
      accuracyPercent: null,
      unansweredQuestions: 2,
    })
    await quiz([1, 0])
    expect((await overview()).quizzes).toMatchObject({
      accuracyPercent: 0,
      answeredQuestions: 2,
      unansweredQuestions: 2,
    })
  })
  it.each([
    'version',
    'title',
    'prompt',
    'topic',
    'extra',
    'duplicate',
    'options',
    'index',
    'score',
    'answer',
    'key',
    'timestamp',
    'missing',
    'scalar',
  ])('BE-05/12 rejects corrupt %s even outside the feed, without repair', async (field) => {
    const { id } = await quiz()
    const row = await db.quizAttempt.findUniqueOrThrow({ where: { id } })
    const data = structuredClone(row.snapshotJson) as {
      title: string
      version: number
      questions: Record<string, Prisma.InputJsonValue>[]
    }
    const first = data.questions[0]!
    switch (field) {
      case 'version':
        data.version = 7
        break
      case 'title':
        data.title = ' '
        break
      case 'prompt':
        first.prompt = '😀'.repeat(251)
        break
      case 'topic':
        first.topic = { id: 'bad', label: 'X' }
        break
      case 'extra':
        first.extra = true
        break
      case 'duplicate':
        data.questions[1]!.prompt = first.prompt!
        break
      case 'options':
        first.options = ['Ａ', 'a', 'b', 'c']
        break
      case 'index':
        first.correctIndex = 1
        break
      case 'answer':
        await db.quizAnswer.updateMany({ where: { attemptId: id }, data: { isCorrect: true } })
        break
      case 'key':
        await db.quizAnswer.updateMany({
          where: { attemptId: id, selectedIndex: null },
          data: { snapshotQuestionKey: randomUUID() },
        })
        break
      case 'missing':
        await db.quizAnswer.deleteMany({ where: { attemptId: id, selectedIndex: null } })
        break
    }
    await db.quizAttempt.update({
      where: { id },
      data: {
        snapshotJson: field === 'scalar' ? false : data,
        submittedAt: field === 'timestamp' ? null : at(40 * day),
        score: field === 'score' ? 49 : 50,
      },
    })
    const original = await db.quizAttempt.findUnique({
      where: { id },
      include: { answers: { orderBy: { id: 'asc' } } },
    })
    const response = await get().expect(409).expect('Cache-Control', 'private, no-store')
    expect(response.body.error.code).toBe('INVALID_ATTEMPT')
    await rejectRecommendations()
    const invalid = await getTopics().expect(409)
    expect(invalid.body.error.code).toBe('INVALID_ATTEMPT')
    expect(invalid.text).not.toMatch(/secret|prompt|snapshot|Câu/i)
    if (field === 'timestamp') await getTopics('?days=7').expect(409)
    else expect((await topics('?days=30')).items[0]?.answeredCount).toBe(0)
    expect(response.text).not.toMatch(/secret|prompt|snapshot|Câu/i)
    expect(
      await db.quizAttempt.findUnique({
        where: { id },
        include: { answers: { orderBy: { id: 'asc' } } },
      }),
    ).toEqual(original)
    expect((await overview('', 'foreign')).quizzes.accuracyPercent).toBeNull()
  })
  it('BE-06/09 checks both owners, due equality, distinct reviews and cascade', async () => {
    const a = await card()
    const b = await card(owner.id, owner.id, at(1))
    await card(owner.id, owner.id, at(-1))
    const bad = await card(owner.id, other())
    await card(other(), owner.id)
    await card(other(), other())
    for (const id of [a.id, b.id, bad.id]) await review(id, at(day))
    await review(a.id, at(2 * day))
    const data = await overview()
    expect(data.flashcards).toEqual({ totalCards: 3, dueCards: 2 })
    expect(data.activity.items).toHaveLength(3)
    expect(
      data.activity.items.every(
        (i) => i.type === 'FLASHCARD_REVIEWED' && [a.deckId, b.deckId].includes(i.deckId),
      ),
    ).toBe(true)
    expect((await overview('', 'foreign')).flashcards).toEqual({ totalCards: 1, dueCards: 1 })
    expect(await db.flashcardReview.count({ where: { flashcardId: a.id } })).toBe(2)
    await db.flashcard.delete({ where: { id: a.id } })
    expect((await overview()).activity.items).toHaveLength(1)
    await db.flashcardDeck.delete({ where: { id: b.deckId } })
    expect((await overview()).activity.items).toHaveLength(0)
  })
  it('BE-07 includes both UTC bounds and excludes timestamps one millisecond outside', async () => {
    const offsets = [-1, 0, 7 * day, 7 * day + 1, 30 * day, 30 * day + 1]
    for (const ago of offsets) await path(1, 1, at(ago))
    const week = await overview('?days=7')
    const month = await overview('?days=30')
    expect(week.activity.items.map((i) => i.occurredAt)).toEqual(
      offsets.slice(1, 3).map((n) => at(n).toISOString()),
    )
    expect(month.activity.items.map((i) => i.occurredAt)).toEqual(
      offsets.slice(1, 5).map((n) => at(n).toISOString()),
    )
    expect(month).toEqual({
      ...week,
      days: 30,
      activityFrom: at(30 * day).toISOString(),
      activity: month.activity,
    })
    expect(week.learningPaths).toMatchObject({ totalItems: 6, progressPercent: 100 })
  })
  it('BE-08 merges all sources before limiting and breaks ties by type then descending id', async () => {
    const f = await card()
    await review(f.id, at())
    await quiz()
    const c = await course('PUBLISHED', 1, 1)
    await db.enrollment.update({ where: { id: c.enrollmentId }, data: { enrolledAt: at() } })
    await db.lessonProgress.updateMany({
      where: { enrollmentId: c.enrollmentId },
      data: { completedAt: at() },
    })
    await path(1, 0, at())
    expect((await overview()).activity.items.map((i) => i.type)).toEqual([
      'COURSE_ENROLLED',
      'FLASHCARD_REVIEWED',
      'LESSON_COMPLETED',
      'PATH_CREATED',
      'QUIZ_SUBMITTED',
    ])
    const ids = Array.from({ length: 40 }, () => randomUUID())
    await db.learningPath.createMany({
      data: ids.map((id) => ({ ...pathData(owner.id, 'Path', at(101)), id })),
    })
    await db.learningPath.createMany({ data: ids.map(() => pathData(other(), 'Foreign', at())) })
    const feed = (await overview()).activity
    expect(feed.items).toHaveLength(20)
    expect(feed.hasMore).toBe(true)
    expect(feed.items.slice(5).map((i) => i.id)).toEqual(ids.sort().reverse().slice(0, 15))
    expect((await overview()).activity).toEqual(feed)
  })
  it('BE-10 rejects invalid requests, spoofing and denied roles or sessions with no-store', async () => {
    await path(1, 1, at(), other())
    for (const q of [
      'days=0',
      'days=-7',
      'days=07',
      'days=7.0',
      'days=14',
      'days=7&days=30',
      'days[]=7',
      'days=',
      'ownerId=' + other(),
      'userId=' + other(),
      'x'.repeat(4100),
    ])
      await get('?' + q)
        .expect(400)
        .expect('Cache-Control', 'private, no-store')
    await get().send({ days: 7 }).expect(400)
    await request(app()).post(url).set('Authorization', 'Bearer owner').expect(405)
    await request(app()).head(url).set('Authorization', 'Bearer owner').expect(405)
    await request(app()).get(url).expect(401).expect('Cache-Control', 'private, no-store')
    await get('', 'admin').expect(403).expect('Cache-Control', 'private, no-store')
    expect((await get().set('X-Owner-Id', other()).expect(200)).body.data.activity.items).toEqual(
      [],
    )
    expect((await overview('', 'foreign')).learningPaths.totalPaths).toBe(1)
    const where = { id: owner.id }
    await db.user.update({ where, data: { role: 'ADMIN' } })
    await get().expect(403)
    await db.user.update({ where, data: { role: 'STUDENT', emailVerifiedAt: null } })
    await get().expect(401)
    await db.user.update({ where, data: { emailVerifiedAt: new Date() } })
    await db.session.update({ where: { id: owner.sessionId }, data: { expiresAt: new Date(0) } })
    await get().expect(401)
    await db.session.update({
      where: { id: owner.sessionId },
      data: { expiresAt: new Date(Date.now() + 100000), revokedAt: new Date() },
    })
    await get().expect(401)
  })
  it('BE-11 holds a consistent snapshot across a committed peer write and samples the clock once', async () => {
    await path(1, 1)
    const clock = vi.fn(() => time)
    const client = db.$extends({
      query: {
        async $queryRaw({ args, query }) {
          const result = await query(args)
          if (Array.isArray(result) && result[0] && 'totalPaths' in result[0]) {
            await peer.learningPath.create({ data: pathData(owner.id, 'Concurrent', at()) })
          }
          return result
        },
      },
    }) as unknown as Database
    const prior = (await get('', 'owner', app(client, clock)).expect(200)).body.data
    expect(clock).toHaveBeenCalledOnce()
    expect(prior.learningPaths.totalPaths).toBe(1)
    expect(prior.activity.items).toHaveLength(1)
    const next = await overview()
    expect(next.learningPaths.totalPaths).toBe(2)
    expect(next.activity.items).toHaveLength(2)
    expect(await db.aiUsageLog.count({ where: { userId: owner.id } })).toBe(0)
    expect(await db.learningSession.count({ where: { userId: owner.id } })).toBe(0)
  })
  it('BE-12 aggregates beyond previews and measures owner queries on a large fixture', async () => {
    const { id } = await quiz()
    const original = await db.quizAttempt.findUniqueOrThrow({
      where: { id },
      include: { answers: true },
    })
    const ids = Array.from({ length: 120 }, () => randomUUID())
    await db.quizAttempt.createMany({
      data: ids.map((key) => ({
        id: key,
        userId: owner.id,
        createdAt: original.createdAt,
        submittedAt: at(),
        status: 'SUBMITTED' as const,
        score: 50,
        snapshotJson: original.snapshotJson!,
      })),
    })
    await db.quizAnswer.createMany({
      data: ids.flatMap((attemptId) =>
        original.answers.map(({ selectedIndex, isCorrect, snapshotQuestionKey }) => ({
          attemptId,
          snapshotQuestionKey,
          selectedIndex,
          isCorrect,
        })),
      ),
    })
    await db.learningPath.createMany({
      data: Array.from({ length: 500 }, (_, i) => pathData(owner.id, 'Path ' + i, at(i))),
    })
    const result = await overview()
    expect(result.learningPaths.totalPaths).toBe(500)
    expect(result.quizzes).toMatchObject({
      submittedAttempts: 121,
      correctAnswers: 242,
      answeredQuestions: 363,
      totalQuestions: 484,
    })
    expect(result.activity.items).toHaveLength(20)
    await db.topic.createMany({
      data: ids.map((id) => ({ ownerId: owner.id, label: 'Topic', normalizedName: id })),
    })
    expect((await topics('?page=2')).pagination.total).toBe(121)
    for (const [name, sql] of [
      ['topics', topicCountsSql(owner.id, at(), null, 2, 20)],
      ['progress', progressSql(owner.id, at())],
      ['quiz', quizTotalsSql(owner.id)],
      ['feed', activitySql(owner.id, at(7 * day), at())],
    ] as const) {
      const [plan] = await db.$queryRaw<
        { 'QUERY PLAN': { Plan: { 'Actual Rows': number }; 'Execution Time': number }[] }[]
      >(Prisma.sql`EXPLAIN (ANALYZE,FORMAT JSON) ${sql}`)
      const info = plan!['QUERY PLAN'][0]!
      expect(info.Plan['Actual Rows']).toBe(name === 'topics' ? 20 : name === 'feed' ? 21 : 1)
      console.info('T20 PLAN', name, 'rows', info.Plan['Actual Rows'], 'ms', info['Execution Time'])
    }
  })
  describe('ANA-02 • topic results', () => {
    it('BE-01 counts canonical path, card, unused and blank-only topics without inventing samples', async () => {
      expect(await topics()).toEqual({
        asOf: at().toISOString(),
        days: null,
        from: null,
        items: [],
        pagination: { page: 1, limit: 20, total: 0 },
      })
      await path(2)
      await card()
      await topic()
      await quiz([null, null])
      const data = await topics()
      expect(data.pagination.total).toBe(4)
      for (const row of data.items)
        expect(row).toMatchObject({
          correctCount: 0,
          answeredCount: 0,
          accuracy: null,
          classification: 'INSUFFICIENT_DATA',
        })
      expect(await db.topic.count({ where: { ownerId: owner.id } })).toBe(4)
    })
    it('BE-02/03 measures weighted samples across attempts and multiple topics in one quiz', async () => {
      const matrix = [
        [0, 1, 'INSUFFICIENT_DATA'],
        [0, 2, 'INSUFFICIENT_DATA'],
        [2, 2, 'INSUFFICIENT_DATA'],
        [1, 3, 'INSUFFICIENT_DATA'],
        [0, 4, 'INSUFFICIENT_DATA'],
        [0, 5, 'REINFORCE'],
        [2, 5, 'REINFORCE'],
        [3, 5, 'PRACTICE_MORE'],
        [4, 5, 'GOOD'],
        [5, 5, 'GOOD'],
      ] as const
      const ids = await Promise.all(matrix.map(async () => (await topic()).id))
      for (let round = 0; round < 5; round++) {
        const { service, source } = await quiz(
          matrix.map(([c, n], i) => (round >= n ? null : round < c ? i % 4 : (i + 1) % 4)),
          ids,
        )
        if (!round) await service.start(owner, source.id, randomUUID())
      }
      const { items } = await topics()
      expect(items).toHaveLength(matrix.length)
      matrix.forEach(([correctCount, answeredCount, classification], i) => {
        expect(items.find((x) => x.topicId === ids[i])).toMatchObject({
          correctCount,
          answeredCount,
          accuracy: (correctCount / answeredCount) * 100,
          classification,
        })
      })
    })
    it('BE-04 follows snapshot topic identity through source reassignment, document and quiz deletion', async () => {
      const old = await topic(),
        current = await topic()
      const { source } = await quiz([0, 1, 2, null], [old.id, current.id, current.id, old.id])
      const doc = await db.document.create({
        data: {
          ownerId: owner.id,
          objectKey: randomUUID(),
          title: 'Test',
          originalName: 'file.txt',
          mimeType: 'text/plain',
          sizeBytes: 1,
        },
      })
      await db.quiz.update({
        where: { id: source.id },
        data: {
          documentId: doc.id,
          questions: {
            updateMany: {
              where: { sortOrder: 0 },
              data: { topicId: current.id, sortOrder: 8, prompt: 'Edited' },
            },
          },
        },
      })
      await db.topic.update({ where: { id: old.id }, data: { label: 'Renamed' } })
      const before = await topics()
      expect(before.items.find((i) => i.topicId === old.id)).toMatchObject({
        label: 'Renamed',
        correctCount: 1,
        answeredCount: 1,
      })
      expect(before.items.find((i) => i.topicId === current.id)?.answeredCount).toBe(2)
      await db.document.delete({ where: { id: doc.id } })
      await db.quiz.delete({ where: { id: source.id } })
      expect(await topics()).toEqual(before)
    })
    it('BE-05 isolates equal labels and rejects spoofing, guest, admin, locked, unverified and revoked sessions', async () => {
      const local = await topic(),
        foreign = await topic(other())
      await quiz([0], [local.id])
      const res = await getTopics().set('X-Owner-Id', other()).expect(200)
      expect(res.body.data.items).toMatchObject([{ topicId: local.id, correctCount: 1 }])
      expect(res.text).not.toContain(foreign.id)
      expect((await topics('', 'foreign')).items).toMatchObject([
        { topicId: foreign.id, answeredCount: 0 },
      ])
      await request(app()).get(topicUrl).expect(401).expect('Cache-Control', 'private, no-store')
      await getTopics('', 'admin').expect(403).expect('Cache-Control', 'private, no-store')
      await getTopics('', 'invalid').expect(401)
      const where = { id: owner.id }
      await db.user.update({ where, data: { status: 'LOCKED' } })
      await getTopics().expect(401)
      await db.user.update({ where, data: { status: 'ACTIVE', emailVerifiedAt: null } })
      await getTopics().expect(401)
      await db.user.update({ where, data: { emailVerifiedAt: new Date(), role: 'ADMIN' } })
      await getTopics().expect(403)
      await db.user.update({ where, data: { role: 'STUDENT' } })
      await db.session.update({ where: { id: owner.sessionId }, data: { revokedAt: new Date() } })
      await getTopics().expect(401).expect('Cache-Control', 'private, no-store')
    })
    it.each(['missing', 'foreign', 'scalar', 'duplicate key', 'bad array'])(
      'BE-06 rejects %s topic facts even off-page and on blanks',
      async (mode) => {
        const { id } = await quiz()
        const foreign = await topic(other())
        const row = await db.quizAttempt.findUniqueOrThrow({ where: { id } })
        const data = row.snapshotJson as { questions: Record<string, Prisma.InputJsonValue>[] }
        const blank = data.questions[3]!
        if (mode === 'bad array') Object.assign(data, { questions: 1 })
        else if (mode === 'scalar') Object.assign(data.questions, { 3: 1 })
        else if (mode === 'duplicate key') blank.questionKey = data.questions[0]!.questionKey!
        else blank.topic = { id: mode === 'missing' ? randomUUID() : foreign.id, label: 'Private' }
        await db.quizAttempt.update({ where: { id }, data: { snapshotJson: data } })
        await rejectRecommendations()
        const res = await getTopics('?page=99&limit=1')
          .expect(409)
          .expect('Cache-Control', 'private, no-store')
        expect(res.body.error.code).toBe('INVALID_ATTEMPT')
        expect(res.text).not.toContain(foreign.id)
        expect(res.text).not.toMatch(/Private|secret|prompt|items/i)
        if (mode === 'foreign' || mode === 'missing')
          expect((await overview()).quizzes.answeredQuestions).toBe(3)
      },
    )
    it('BE-07 uses submittedAt with inclusive UTC bounds, excludes future and keeps zero rows', async () => {
      const offsets = [-1, 0, 7 * day, 7 * day + 1, 30 * day, 30 * day + 1]
      const ids: string[] = []
      for (const ago of offsets) {
        const t = await topic()
        ids.push(t.id)
        const { id } = await quiz([0], [t.id])
        await db.quizAttempt.update({ where: { id }, data: { submittedAt: at(ago) } })
      }
      for (const days of [null, 7, 30] as const) {
        const data = await topics(days ? '?days=' + days : '')
        expect(data.days).toBe(days)
        expect(data.from).toBe(days ? at(days * day).toISOString() : null)
        expect(data.items).toHaveLength(6)
        offsets.forEach((n, i) =>
          expect(data.items.find((item) => item.topicId === ids[i])?.answeredCount).toBe(
            Number(n >= 0 && (!days || n <= days * day)),
          ),
        )
      }
    })
    it('BE-07 rejects noncanonical or duplicate params, selectors, methods and GET bodies', async () => {
      for (const q of [
        'days=',
        'days[]=7',
        'days=14',
        'days=07',
        'days=7&days=7',
        'limit=',
        'limit=101',
        'page=100001',
        'page=-1',
        'page=1.0',
        'page=0',
        'page=01',
        'page[]=1',
        'page=1&page=2',
        'limit=1&limit=1',
        'search=x',
        'sort=createdAt:desc',
        'ownerId=x',
        'userId=x',
        'topicId=x',
        'x'.repeat(4100),
      ])
        await getTopics('?' + q)
          .expect(400)
          .expect('Cache-Control', 'private, no-store')
      await getTopics().send({ ownerId: owner.id }).expect(400)
      await request(app()).post(topicUrl).set('Authorization', 'Bearer owner').expect(405)
      await request(app()).head(topicUrl).set('Authorization', 'Bearer owner').expect(405)
    })
    it('BE-08 sorts pages across all owner topics and matches overview without fan-out', async () => {
      const ids = Array.from({ length: 25 }, () => randomUUID())
      await db.topic.createMany({
        data: ids
          .map((id, i) => ({
            id,
            label: 'Same',
            normalizedName: String(i).padStart(2, '0'),
            ownerId: owner.id,
          }))
          .reverse(),
      })
      await quiz([0, 1, 0, null], [ids[0]!, ids[19]!, ids[20]!, ids[20]!])
      await quiz([0, 0], [ids[20]!, ids[24]!])
      const first = await topics()
      const next = await topics('?page=2')
      expect(first.pagination).toEqual({ page: 1, limit: 20, total: 25 })
      expect(await topics('?page=1&limit=20')).toEqual(first)
      const all = first.items.concat(next.items)
      expect(all.map((r) => r.topicId)).toEqual(ids)
      expect(await topics('?page=3')).toMatchObject({
        items: [],
        pagination: { total: 25, page: 3 },
      })
      expect((await overview()).quizzes).toMatchObject({
        correctAnswers: all.reduce((n, r) => n + r.correctCount, 0),
        answeredQuestions: all.reduce((n, r) => n + r.answeredCount, 0),
      })
    })
    it('BE-09 uses a single snapshot before a peer commit and serializes a pending revoke', async () => {
      await topic()
      const clock = vi.fn(() => time)
      let revoke: Promise<unknown> | undefined
      const client = db.$extends({
        query: {
          async $queryRaw({ args, query }) {
            const result = await query(args)
            if (
              Array.isArray(result) &&
              result[0] &&
              'id' in result[0] &&
              !('invalid' in result[0])
            ) {
              await peer.topic.create({
                data: { ownerId: owner.id, label: 'Later', normalizedName: 'later' },
              })
              revoke = peer.session
                .update({ where: { id: owner.sessionId }, data: { revokedAt: new Date() } })
                .then(() => undefined)
            }
            return result
          },
        },
      }) as unknown as Database
      const response = await getTopics('', 'owner', app(client, clock)).expect(200)
      expect(response.body.data.pagination.total).toBe(1)
      expect(response.body.data.items).toHaveLength(1)
      expect(clock).toHaveBeenCalledOnce()
      expect(revoke).toBeDefined()
      await revoke
      await getTopics().expect(401)
      expect(await db.topic.count({ where: { ownerId: owner.id } })).toBe(2)
      expect(await db.aiUsageLog.count({ where: { userId: owner.id } })).toBe(0)
    })
  })
})
