import { randomUUID } from 'node:crypto'
import http from 'supertest'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import { createAiService } from '../src/modules/ai/ai.service.js'
import { createAiUsage } from '../src/modules/ai/ai-usage.service.js'
import { AiError, type AiProvider, type AiService } from '../src/modules/ai/index.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'
import { createLearningPathRouter } from '../src/modules/learning-path/learning-path.routes.js'
import {
  createLearningPathService,
  pathReceipt,
} from '../src/modules/learning-path/learning-path.service.js'
import { readAnalytics } from '../src/modules/analytics/analytics.service.js'
import { readTopicStats } from '../src/modules/analytics/topics.service.js'
import { readRecommendations } from '../src/modules/analytics/recommendations.service.js'

const url = '/api/v1/learning-paths'
const settings = { goal: 'Học ReactJS', level: 'BEGINNER', targetDays: 30, minutesPerDay: 120 }
const input = () => ({ ...settings, requestKey: randomUUID(), confirmProviderTransfer: true })
const task = {
  title: 'JSX',
  topicLabel: 'React',
  description: 'Tạo component',
  estimatedMinutes: 900,
}
const draft = {
  title: 'ReactJS',
  items: ['JSX', 'State', 'Hooks', 'Demo'].map((title) => ({ ...task, title })),
}
const save = () => ({ ...settings, ...draft, mode: 'ai', requestKey: randomUUID() })
const payload = JSON.stringify(draft)
const meta = {
  provider: 'mock',
  generationModel: 'fixture',
  embeddingModel: 'none',
  dimension: 2,
  formatVersion: 'test',
}
const gate = () => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}

// Registered inside the existing opt-in suite, after its DB URL and identity checks.
export function testPathAI(database: () => Database) {
  describe('PATH-02 T06 / T14', () => {
    let db: Database, peer: Database, owner: AuthIdentity, other: AuthIdentity
    const ids: string[] = []
    const session = () => ({
      id: randomUUID(),
      refreshHash: randomUUID(),
      expiresAt: new Date(Date.now() + 600000),
    })
    async function user(role: AuthIdentity['role']) {
      const row = session()
      const { id } = await db.user.create({
        data: {
          email: randomUUID() + '@example.test',
          displayName: 'Fixture',
          passwordHash: randomUUID(),
          role,
          emailVerifiedAt: new Date(),
          sessions: { create: row },
        },
        select: { id: true },
      })
      ids.push(id)
      return { id, sessionId: row.id, role }
    }
    beforeEach(async () => {
      db = database()
      peer = createDatabase(process.env.DATABASE_URL!)
      expect(await peer.$queryRaw`SELECT current_database() AS db,current_user AS role`).toEqual([
        { db: 'brainspace_test', role: 'brainspace_app' },
      ])
      owner = await user('STUDENT')
      other = await user('INSTRUCTOR')
    })
    afterEach(async () => {
      try {
        const ownerId = { in: ids.splice(0) }
        await db.$transaction([
          db.aiUsageLog.deleteMany({ where: { userId: ownerId } }),
          db.learningPath.deleteMany({ where: { ownerId } }),
          db.flashcardDeck.deleteMany({ where: { ownerId } }),
          db.quiz.deleteMany({ where: { ownerId } }),
          db.topic.deleteMany({ where: { ownerId } }),
          db.user.deleteMany({ where: { id: ownerId } }),
        ])
      } finally {
        await peer.$disconnect()
      }
    })
    function server(ai?: AiService, client = db, actor = owner) {
      const verify = async (token: string) => (token === 'fixture' ? actor : null)
      return http(
        createApp(readEnv({ NODE_ENV: 'test' }), {
          learningPathRouter: createLearningPathRouter(client, verify, ai),
        }),
      )
    }
    function mock(
      reply: () => Promise<string> = async () => payload,
      timeout = 30000,
      before?: () => Promise<void>,
    ) {
      const send = vi.fn(reply)
      const embed = vi.fn<AiProvider['embed']>()
      const generate = vi.fn<AiProvider['generate']>(async (_data, _signal, dispatch) => {
        await before?.()
        return dispatch(async () => ({ value: await send() }))
      })
      const ai = createAiService({ metadata: meta, generate, embed }, createAiUsage(db), timeout)
      return { send, embed, generate, ai }
    }
    const post = (ai?: AiService, actor = owner) =>
      server(ai, db, actor)
        .post(url + '/generate')
        .set('Authorization', 'Bearer fixture')
    const confirm = (client = db, actor = owner) =>
      server(undefined, client, actor).post(url).set('Authorization', 'Bearer fixture')
    const get = (id: string, actor = owner) =>
      server(undefined, peer, actor)
        .get(url + '/' + id)
        .set('Authorization', 'Bearer fixture')
    const counts = () =>
      Promise.all([
        db.learningPath.count({ where: { ownerId: owner.id } }),
        db.learningPathItem.count({ where: { path: { ownerId: owner.id } } }),
        db.topic.count({ where: { ownerId: owner.id } }),
      ])
    const usage = () =>
      db.aiUsageLog.findMany({
        where: { userId: owner.id },
        select: { status: true, operation: true, dispatchedAt: true },
      })
    it('OFF and malformed inputs never reserve or write, private responses use no-store', async () => {
      const m = mock()
      for (const ai of [undefined, m.ai]) {
        const res = await server(ai).get(url).set('Authorization', 'Bearer fixture').expect(200)
        expect(res.body.data.generationEnabled).toBe(!!ai)
      }
      await post().send(input()).expect(503).expect('Cache-Control', 'private, no-store')
      await post(m.ai)
        .send({ ...input(), confirmProviderTransfer: false })
        .expect(400)
      await post(m.ai)
        .send({ ...input(), ownerId: other.id })
        .expect(400)
      await post(m.ai).type('json').send('{').expect(400)
      await post(m.ai).type('text').send('x').expect(415)
      await post(m.ai).set('Content-Encoding', 'gzip').send(input()).expect(415)
      await post(m.ai)
        .type('json')
        .send(Buffer.from([123, 255, 125]))
        .expect(400)
      await confirm()
        .send({ ...save(), goal: 'x'.repeat(102401) })
        .expect(413)
        .expect('Cache-Control', 'private, no-store')
      await confirm()
        .send({ ...save(), items: [{ ...task, status: 'COMPLETED' }] })
        .expect(400)
      expect(m.generate).not.toHaveBeenCalled()
      expect(await usage()).toEqual([])
      expect(await counts()).toEqual([0, 0, 0])
    })
    it('generates ReactJS 30 × 120 once with strict minimal context, no domain data or embedding', async () => {
      const m = mock(),
        data = input()
      const res = await post(m.ai)
        .send(data)
        .expect(200)
        .expect('Cache-Control', 'private, no-store')
      expect(res.body.data).toEqual({ ...settings, ...draft })
      expect(m.generate).toHaveBeenCalledTimes(1)
      const sent = m.generate.mock.calls[0]![0]
      expect(sent.context).toEqual([JSON.stringify(settings)])
      expect(sent.maxOutputTokens).toBe(1024)
      expect(sent.jsonSchema).toMatchObject({ additionalProperties: false })
      expect(Buffer.byteLength(JSON.stringify(sent))).toBeLessThanOrEqual(24576)
      expect(Buffer.byteLength(sent.prompt)).toBeLessThanOrEqual(8192)
      for (const s of [owner.id, owner.sessionId, data.requestKey, '@example.test'])
        expect(JSON.stringify(sent)).not.toContain(s)
      expect(m.embed).not.toHaveBeenCalled()
      expect(await counts()).toEqual([0, 0, 0])
      expect((await readAnalytics(db, owner, 7, Date.now)).learningPaths.totalPaths).toBe(0)
      await post(m.ai).send(data).expect(409)
      expect(m.send).toHaveBeenCalledTimes(1)
      expect(await usage()).toEqual([
        { operation: 'GENERATE_STRUCTURED', status: 'SUCCESS', dispatchedAt: expect.any(Date) },
      ])
      console.info(
        'LP02 counts 0/0/0 • input bytes',
        Buffer.byteLength(JSON.stringify(sent)),
        'prompt bytes',
        Buffer.byteLength(sent.prompt),
        'output bytes',
        Buffer.byteLength(payload),
      )
    })
    it.each([
      [1, 15],
      [365, 480],
    ])('uses request bounds %i × %i and accepts one stage', async (targetDays, minutesPerDay) => {
      const m = mock(async () =>
        JSON.stringify({
          ...draft,
          items: [{ ...task, estimatedMinutes: targetDays * minutesPerDay }],
        }),
      )
      const r = await post(m.ai, other)
        .send({ ...input(), targetDays, minutesPerDay, goal: 'ệ'.repeat(933) + 'x' })
        .expect(200)
      expect(r.body.data).toMatchObject({ targetDays, minutesPerDay })
    })
    it.each([
      'json',
      'sum',
      'field',
      'empty',
      'type',
      'invalidTopic',
      'timeout',
      'offline',
      'rate',
    ])('rejects %s after one dispatch with FAILED usage and no partial writes', async (kind) => {
      const m = mock(
        async () => {
          if (kind === 'json') return 'broken'
          if (kind === 'timeout') return new Promise<string>(() => {})
          if (kind === 'offline') throw new AiError('PROVIDER_UNAVAILABLE')
          if (kind === 'rate') throw new AiError('PROVIDER_RATE_LIMITED')
          if (kind === 'empty') return JSON.stringify({ ...draft, items: [] })
          const patch =
            kind === 'sum'
              ? { estimatedMinutes: 901 }
              : kind === 'field'
                ? { ownerId: other.id }
                : kind === 'type'
                  ? { estimatedMinutes: '1' }
                  : { topicLabel: ' ' }
          return JSON.stringify({
            ...draft,
            items: [{ ...task, ...patch }, ...draft.items.slice(1)],
          })
        },
        kind === 'timeout' ? 30 : 30000,
      )
      const res = await post(m.ai)
        .send(input())
        .expect(kind === 'timeout' ? 504 : kind === 'offline' ? 503 : kind === 'rate' ? 429 : 502)
      expect(res.text).not.toContain(settings.goal)
      expect(m.send).toHaveBeenCalledTimes(1)
      expect(await usage()).toEqual([
        { status: 'FAILED', operation: 'GENERATE_STRUCTURED', dispatchedAt: expect.any(Date) },
      ])
      expect(await counts()).toEqual([0, 0, 0])
    })
    it('rejects exhausted UTC quota before dispatch', async () => {
      const [clock] = await db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() as now`
      await db.aiUsageLog.createMany({
        data: Array.from({ length: 20 }, () => ({
          userId: owner.id,
          operation: 'GENERATE_TEXT',
          requestKey: randomUUID(),
          status: 'SUCCESS' as const,
          dispatchedAt: clock!.now,
        })),
      })
      const m = mock()
      await post(m.ai).send(input()).expect(429)
      expect(m.send).not.toHaveBeenCalled()
      expect(await usage()).toHaveLength(20)
      expect(await counts()).toEqual([0, 0, 0])
    })
    it.each(['before', 'after'])(
      'rechecks revocation %s dispatch and denies confirm',
      async (when) => {
        const revoke = async () => {
          await peer.session.update({
            where: { id: owner.sessionId },
            data: { revokedAt: new Date() },
          })
        }
        const m = mock(
          async () => {
            if (when === 'after') await revoke()
            return payload
          },
          30000,
          when === 'before' ? revoke : undefined,
        )
        await post(m.ai).send(input()).expect(401)
        expect(m.send).toHaveBeenCalledTimes(when === 'before' ? 0 : 1)
        expect((await usage())[0]).toMatchObject(
          when === 'before'
            ? { status: 'FAILED', dispatchedAt: null }
            : { status: 'SUCCESS', dispatchedAt: expect.any(Date) },
        )
        await confirm().send(save()).expect(401)
        expect(await counts()).toEqual([0, 0, 0])
      },
    )
    it('confirms edits with AI off, canonical topics shared across features, progress 0 → 50%, no weak evidence', async () => {
      const service = createLearningPathService(db)
      const { data: existing } = await service.topic(owner, 'React')
      await db.flashcardDeck.create({
        data: {
          ownerId: owner.id,
          title: 'Deck',
          cards: {
            create: {
              topicId: existing.id,
              front: 'a',
              back: 'b',
              dueAt: new Date(Date.now() + 86400000),
            },
          },
        },
      })
      await db.quiz.create({
        data: {
          ownerId: owner.id,
          title: 'Quiz',
          difficulty: 'BEGINNER',
          questions: {
            create: {
              topicId: existing.id,
              prompt: 'P',
              optionsJson: ['A', 'B', 'C', 'D'],
              correctIndex: 0,
              sortOrder: 0,
              explanation: 'E',
            },
          },
        },
      })
      const data = {
        ...save(),
        title: 'Edited',
        items: [
          { ...task, title: 'New', topicLabel: ' React   State ' },
          { ...task, topicLabel: 'ＲＥＡＣＴ' },
          { title: 'Edited', topicId: existing.id, description: '', estimatedMinutes: 20 },
          { ...task, topicLabel: 'react state' },
        ],
      }
      const { body } = await confirm().send(data).expect(201)
      const id = pathReceipt(owner.id, data.requestKey)
      expect(body.data).toMatchObject({
        id,
        title: data.title,
        progress: 0,
        total: 4,
        completed: 0,
        status: 'NOT_STARTED',
      })
      const detail = (await get(id).expect(200)).body.data
      expect(detail.items.map((i: { title: string }) => i.title)).toEqual(
        data.items.map((i) => i.title),
      )
      expect(detail.items.map((i: { sortOrder: number }) => i.sortOrder)).toEqual([0, 1, 2, 3])
      expect(detail.items).toMatchObject([
        { topic: { label: 'React State' } },
        { topicId: existing.id },
        { topicId: existing.id },
        { topicId: detail.items[0].topicId },
      ])
      expect(detail.items.every((i: { status: string }) => i.status === 'NOT_STARTED')).toBe(true)
      for (const row of detail.items.slice(0, 2))
        await service.updateItem(owner, row.id, { status: 'COMPLETED' })
      expect((await get(id)).body.data.progress).toBe(50)
      expect((await readAnalytics(db, owner, 7, Date.now)).learningPaths).toMatchObject({
        totalPaths: 1,
        totalItems: 4,
        completedItems: 2,
        progressPercent: 50,
      })
      expect(
        (await readTopicStats(db, owner, { page: 1, limit: 10 })).items.map((t) => t.answeredCount),
      ).toEqual([0, 0])
      expect((await readRecommendations(db, owner)).weakTopics).toEqual([])
      expect(await usage()).toEqual([])
    })
    it('rolls back paths and new topics after foreign ID or failure inside item batch', async () => {
      const service = createLearningPathService(db)
      const prior = (await service.topic(owner, 'Prior')).data
      const foreign = (await service.topic(other, 'React')).data
      await confirm()
        .send({
          ...save(),
          items: [
            task,
            { topicId: foreign.id, title: 'Bad', description: '', estimatedMinutes: 1 },
          ],
        })
        .expect(404)
      expect(await counts()).toEqual([0, 0, 1])
      const injected = vi.fn()
      const broken = db.$extends({
        query: {
          learningPathItem: {
            async createMany({ args, query }) {
              await query({ ...args, data: [args.data].flat().slice(0, 2) })
              injected()
              throw Error('test batch failure')
            },
          },
        },
      }) as unknown as Database
      await confirm(broken).send(save()).expect(500)
      expect(injected).toHaveBeenCalledOnce()
      expect(await counts()).toEqual([0, 0, 1])
      expect(await db.topic.findUnique({ where: { id: prior.id } })).toMatchObject(prior)
    })
    it('serializes two sessions across an early 404 and replays without overwrite or AI', async () => {
      const data = save(),
        id = pathReceipt(owner.id, data.requestKey)
      const second = await db.session.create({ data: { ...session(), userId: owner.id } })
      const entered = gate(),
        finish = gate()
      const slow = db.$extends({
        query: {
          learningPathItem: {
            async createMany({ args, query }) {
              const result = await query(args)
              entered.release()
              await finish.wait
              return result
            },
          },
        },
      }) as unknown as Database
      const first = confirm(slow)
        .send(data)
        .then((r) => r)
      await entered.wait
      const competing = gate()
      const concurrent = peer.$extends({
        query: {
          async $queryRaw({ args, query }) {
            competing.release()
            return query(args)
          },
        },
      }) as unknown as Database
      let next
      try {
        await get(id).expect(404)
        next = confirm(concurrent, { ...owner, sessionId: second.id })
          .send({ ...data, title: 'Changed' })
          .then((r) => r)
        await competing.wait
      } finally {
        finish.release()
      }
      const result = await Promise.all([first, next])
      for (const r of result) {
        expect(r.status).toBe(201)
        expect(r.body.data).toMatchObject({ id, title: draft.title, total: 4 })
      }
      await get(id, other).expect(404)
      await confirm()
        .send({ ...data, items: [] })
        .expect(400)
      expect(await counts()).toEqual([1, 4, 1])
      const theirs = await confirm(db, other).send(data).expect(201)
      expect(theirs.body.data.id).not.toBe(id)
      expect((await get(theirs.body.data.id, other)).body.data.items[0].topicId).not.toBe(
        (await get(id)).body.data.items[0].topicId,
      )
      await confirm().send(save()).expect(201)
      expect(await counts()).toEqual([2, 8, 1])
      await db.user.update({ where: { id: owner.id }, data: { status: 'LOCKED' } })
      await confirm().send(data).expect(401)
      expect(await usage()).toEqual([])
    })
  })
}
