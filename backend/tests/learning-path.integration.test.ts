import { testPathAI } from './path-ai.integration.js'
import { randomUUID, randomBytes } from 'node:crypto'
import { hash } from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import { createSessionVerifier } from '../src/modules/auth/session-verifier.js'
import { createAccountRouter } from '../src/modules/account/account.routes.js'
import { createLearningPathRouter } from '../src/modules/learning-path/learning-path.routes.js'

const path = {
  title: 'React',
  goal: 'Build a site',
  targetDays: 30,
  minutesPerDay: 45,
  level: 'BEGINNER',
}
const item = { title: 'JSX', topicLabel: 'React', estimatedMinutes: 20 }
const users: string[] = []
let db: Database
let app: ReturnType<typeof createApp>
let student: string, instructor: string, admin: string

function api(method: 'get' | 'post' | 'patch' | 'delete', url: string, bearer = student) {
  const req = request(app)[method]('/api/v1' + url)
  return bearer ? req.set('Authorization', bearer) : req
}
async function create(title = path.title, bearer = student): Promise<string> {
  const { body } = await api('post', '/learning-paths', bearer)
    .send({ ...path, title })
    .expect(201)
  expect(body.data).toMatchObject({
    title,
    status: 'NOT_STARTED',
    completed: 0,
    total: 0,
    progress: 0,
  })
  expect(body.data).not.toHaveProperty('ownerId')
  return body.data.id
}
async function add(id: string, title: string, bearer = student): Promise<string> {
  const { body } = await api('post', `/learning-paths/${id}/items`, bearer)
    .send({ ...item, title })
    .expect(201)
  return body.data.id
}
const detail = async (id: string) =>
  (await api('get', '/learning-paths/' + id).expect(200)).body.data
const order = (id: string, orderedIds: string[], bearer = student) =>
  api('patch', `/learning-paths/${id}/items/reorder`, bearer).send({ orderedIds })
const idsOf = (items: { id: string }[]) => items.map((i) => i.id)

describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')(
  'Learning Path on isolated PostgreSQL',
  () => {
    testPathAI(() => db)
    beforeAll(async () => {
      const url = new URL(process.env.DATABASE_URL ?? '')
      if (
        process.env.NODE_ENV !== 'test' ||
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        url.hostname !== '127.0.0.1' ||
        url.port !== '5434' ||
        url.pathname !== '/brainspace_test' ||
        url.username !== 'brainspace_app' ||
        url.search ||
        url.hash
      )
        throw new Error('Isolated test DB required')
      db = createDatabase(url.href)
      const [identity] = await db.$queryRaw<
        unknown[]
      >`SELECT current_database() AS db,current_user AS role`
      expect(identity).toEqual({ db: 'brainspace_test', role: 'brainspace_app' })
      const secret = randomBytes(32).toString('hex')
      const origin = 'http://localhost:5173'
      const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
      const verifySession = createSessionVerifier(db, secret)
      app = createApp(config, {
        verifySession,
        accountRouter: createAccountRouter(db, secret, verifySession, config),
        learningPathRouter: createLearningPathRouter(db, verifySession),
      })
      const password = randomBytes(16).toString('hex') + 'Aa1!'
      const passwordHash = await hash(password, 10)
      async function login(role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN') {
        const email = randomUUID() + '@example.test'
        const user = await db.user.create({
          data: {
            email,
            displayName: 'Path test',
            role,
            passwordHash,
            emailVerifiedAt: new Date(),
          },
          select: { id: true },
        })
        users.push(user.id)
        const response = await request(app)
          .post('/api/v1/auth/login')
          .set('Origin', origin)
          .send({ email, password })
          .expect(200)
        return 'Bearer ' + response.body.data.accessToken
      }
      student = await login('STUDENT')
      instructor = await login('INSTRUCTOR')
      admin = await login('ADMIN')
    }, 30000)
    afterAll(async () => {
      if (!db) return
      try {
        if (users.length)
          await db.$transaction([
            db.learningPath.deleteMany({ where: { ownerId: { in: users } } }),
            db.topic.deleteMany({ where: { ownerId: { in: users } } }),
            db.user.deleteMany({ where: { id: { in: users } } }),
          ])
      } finally {
        await db.$disconnect()
      }
    })
    it('protects every route before parsing input, rejects spoofing including generation', async () => {
      for (const [method, url] of [
        ['get', '/learning-paths'],
        ['post', '/learning-paths'],
        ['post', '/learning-paths/generate'],
        ['get', '/learning-paths/id'],
        ['patch', '/learning-paths/id'],
        ['delete', '/learning-paths/id'],
        ['post', '/learning-paths/id/items'],
        ['patch', '/learning-path-items/id'],
        ['delete', '/learning-path-items/id'],
        ['patch', '/learning-paths/id/items/reorder'],
        ['get', '/topics'],
        ['post', '/topics'],
      ] as const) {
        await api(method, url, '').expect(401)
        await api(method, url, admin).expect(403)
      }
      await api('post', '/learning-paths/generate').send(path).expect(400)
      await api('post', '/learning-paths')
        .send({ ...path, ownerId: users[1] })
        .expect(400)
      await api('post', '/topics').send({ label: 'Test', ownerId: users[0] }).expect(400)
      await api('get', '/learning-paths?limit=101').expect(400)
      await api('post', '/learning-paths')
        .send({ ...path, targetDays: 0 })
        .expect(400)
    })
    it('isolates both learner roles and denies foreign paths, items and topics', async () => {
      const foreign = await create('Private instructor', instructor)
      const foreignItem = await add(foreign, 'Private', instructor)
      const own = await create('Private student')
      const ownItem = await add(own, 'Own')
      const { body } = await api('get', '/learning-paths/' + foreign, instructor).expect(200)
      const topicId = body.data.items[0].topicId
      expect((await detail(own)).items[0].topicId).not.toBe(topicId)
      for (const method of ['get', 'patch', 'delete'] as const) {
        await api(method, '/learning-paths/' + foreign)
          .send(method === 'patch' ? { title: 'x' } : undefined)
          .expect(404)
      }
      await api('post', `/learning-paths/${foreign}/items`).send(item).expect(404)
      await api('post', `/learning-paths/${own}/items`).send({ title: 'x', topicId }).expect(404)
      await api('patch', '/learning-path-items/' + ownItem)
        .send({ topicId })
        .expect(404)
      await api('patch', '/learning-path-items/' + foreignItem)
        .send({ status: 'COMPLETED' })
        .expect(404)
      await api('delete', '/learning-path-items/' + foreignItem).expect(404)
      await order(foreign, [foreignItem]).expect(404)
      await order(own, [foreignItem]).expect(409)
      expect(idsOf((await api('get', '/learning-paths?search=private')).body.data.items)).toEqual([
        own,
      ])
      expect(idsOf((await api('get', '/topics')).body.data.items)).not.toContain(topicId)
      await api('get', '/learning-paths/' + own, instructor).expect(404)
      expect((await api('get', '/learning-paths/' + foreign, instructor)).body.data).toEqual(
        body.data,
      )
    })
    it('reuses a single normalized topic on concurrent creates, by label and ID, and retains it after cascade', async () => {
      const topics = await Promise.all(
        ['  ＡPI   Design', 'api design', 'API\tDesign'].map((label) =>
          api('post', '/topics').send({ label }),
        ),
      )
      expect(topics.map((t) => t.status).sort()).toEqual([200, 200, 201])
      const { id: topicId, label } = topics[0]!.body.data
      for (const t of topics) expect(t.body.data).toEqual({ id: topicId, label })
      const found = await api('get', '/topics?search=API%20%20design').expect(200)
      expect(found.body.data).toEqual({
        items: [{ id: topicId, label }],
        pagination: { page: 1, limit: 20, total: 1 },
      })
      const id = await create()
      const first = await api('post', `/learning-paths/${id}/items`)
        .send({ title: 'A', topicLabel: 'api design' })
        .expect(201)
      const second = await api('post', `/learning-paths/${id}/items`)
        .send({ title: 'B', topicId })
        .expect(201)
      expect(first.body.data.topicId).toBe(topicId)
      expect(second.body.data.topic).toEqual({ id: topicId, label })
      const patch = await api('patch', '/learning-paths/' + id)
        .send({ title: 'New', level: 'ADVANCED' })
        .expect(200)
      expect(patch.body.data).toMatchObject({
        title: 'New',
        goal: path.goal,
        level: 'ADVANCED',
        total: 2,
      })
      await api('delete', '/learning-paths/' + id).expect(204, '')
      await api('get', '/learning-paths/' + id).expect(404)
      expect(await db.learningPathItem.count({ where: { pathId: id } })).toBe(0)
      expect(await db.topic.count({ where: { id: topicId } })).toBe(1)
    })
    it('agrees on status, progress and filtered totals after CRUD, status changes, reorder and fresh reads', async () => {
      const title = 'Progress example'
      const id = await create(title)
      async function verify(completed: number, total: number, progress: number, status: string) {
        const expected = { id, completed, total, progress, status }
        expect(await detail(id)).toMatchObject(expected)
        for (const filter of ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED']) {
          const { body } = await api('get', '/learning-paths')
            .query({ search: 'PROGRESS EXAMPLE', status: filter, level: 'BEGINNER' })
            .expect(200)
          expect(body.data.pagination.total).toBe(filter === status ? 1 : 0)
          if (filter === status) expect(body.data.items[0]).toMatchObject(expected)
        }
      }
      await verify(0, 0, 0, 'NOT_STARTED')
      const ids = await Promise.all(['A', 'B', 'C', 'D'].map((title) => add(id, title)))
      await verify(0, 4, 0, 'NOT_STARTED')
      const edit = await api('patch', '/learning-path-items/' + ids[0])
        .send({
          title: 'New',
          topicLabel: 'Hooks',
          description: 'Hooks intro',
          estimatedMinutes: 0,
          status: 'IN_PROGRESS',
        })
        .expect(200)
      expect(edit.body.data).toMatchObject({
        title: 'New',
        topic: { label: 'Hooks' },
        description: 'Hooks intro',
        estimatedMinutes: 0,
      })
      await verify(0, 4, 0, 'IN_PROGRESS')
      const complete = (id: string) =>
        api('patch', '/learning-path-items/' + id)
          .send({ status: 'COMPLETED' })
          .expect(200)
      await Promise.all(ids.slice(0, 2).map(complete))
      await verify(2, 4, 50, 'IN_PROGRESS')
      await order(id, ids).expect(204, '')
      expect(idsOf((await detail(id)).items)).toEqual(ids)
      await verify(2, 4, 50, 'IN_PROGRESS')
      await Promise.all(ids.slice(2).map(complete))
      await verify(4, 4, 100, 'COMPLETED')
      await api('patch', '/learning-path-items/' + ids[0])
        .send({ status: 'NOT_STARTED' })
        .expect(200)
      await verify(3, 4, 75, 'IN_PROGRESS')
      await api('delete', '/learning-path-items/' + ids[1]).expect(204, '')
      await verify(2, 3, (2 / 3) * 100, 'IN_PROGRESS')
    }, 15000)
    it('searches literal titles and sorts by creation then UUID before pagination', async () => {
      const ownerId = users[0]!
      const createdAt = new Date()
      const ids = Array.from({ length: 22 }, () => randomUUID())
        .sort()
        .reverse()
      await db.learningPath.createMany({
        data: ids.map((id) => ({
          ...path,
          id,
          ownerId,
          title: 'A%_\\\\B',
          level: 'ADVANCED',
          createdAt,
        })),
      })
      await create('AxxB')
      const query = { search: 'a%_\\\\b', level: 'ADVANCED', sort: 'createdAt:desc' }
      const first = await api('get', '/learning-paths').query(query).expect(200)
      expect(first.body.data.pagination).toEqual({ page: 1, limit: 20, total: 22 })
      expect(idsOf(first.body.data.items)).toEqual(ids.slice(0, 20))
      const second = await api('get', '/learning-paths')
        .query({ ...query, page: 2 })
        .expect(200)
      expect(idsOf(second.body.data.items)).toEqual(ids.slice(20))
      const empty = await api('get', '/learning-paths')
        .query({ ...query, level: 'BEGINNER' })
        .expect(200)
      expect(empty.body.data.items).toEqual([])
    })
    it('rejects duplicates, stale and wrong-parent IDs, serializes simultaneous sibling writes', async () => {
      const id = await create()
      const a = await add(id, 'A'),
        b = await add(id, 'B'),
        c = await add(id, 'C')
      const other = await add(await create(), 'Other')
      await order(id, [a, b]).expect(409)
      await order(id, [a, b, a]).expect(400)
      await order(id, [a, b, other]).expect(409)
      expect(idsOf((await detail(id)).items)).toEqual([a, b, c])
      const choices = [
        [c, a, b],
        [b, c, a],
      ]
      await Promise.all(choices.map((ids) => order(id, ids).expect(204)))
      expect(choices).toContainEqual(idsOf((await detail(id)).items))
      const [reorder, d] = await Promise.all([
        order(id, [c, b, a]),
        add(id, 'D'),
        api('delete', '/learning-path-items/' + a).expect(204),
        api('patch', '/learning-path-items/' + c)
          .send({ status: 'COMPLETED' })
          .expect(200),
      ])
      expect([204, 409]).toContain(reorder.status)
      const data = await detail(id)
      expect(idsOf(data.items).sort()).toEqual([b, c, d].sort())
      expect(data.completed).toBe(1)
      await order(id, [d, c, b]).expect(204)
      expect((await detail(id)).items.map((i: { sortOrder: number }) => i.sortOrder)).toEqual([
        0, 1, 2,
      ])
    })
  },
)
