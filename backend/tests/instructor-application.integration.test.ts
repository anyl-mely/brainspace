import { randomUUID, randomBytes } from 'node:crypto'
import { hash } from 'bcryptjs'
import sharp from 'sharp'
import request from 'supertest'
import { it, describe, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import { createSessionVerifier } from '../src/modules/auth/session-verifier.js'
import { createAccountRouter } from '../src/modules/account/account.routes.js'
import { createCourseRouter } from '../src/modules/course/course.routes.js'
import type { ObjectStorage } from '../src/storage/object-storage.js'
import { createApplicationRouter } from '../src/modules/instructor-application/routes.js'
import {
  applicationId,
  evidenceId,
  objectKey,
  day,
  retention,
  fileLimit,
} from '../src/modules/instructor-application/schemas.js'
import { cleanEvidence } from '../src/modules/instructor-application/cleanup.js'
import { createEvidenceService } from '../src/modules/instructor-application/evidence.js'

const base = '/api/v1/instructor-applications',
  admin = '/api/v1/admin/instructor-applications'
const fields = {
  applicantName: 'Test applicant',
  education: 'Math',
  expertise: 'Logic',
  motivation: 'Teach',
}
const input = () => ({ ...fields, requestKey: randomUUID() })
const approval = { expectedVersion: 3, decision: 'APPROVE', reason: 'Reviewed' }
const reject = { ...approval, decision: 'REJECT', reason: 'Please clarify' }
const origin = 'http://localhost:5173',
  secret = randomBytes(32).toString('hex')
const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
function barrier() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}
describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')('AUTH-07 • isolated Test', () => {
  let db: Database,
    peer: Database,
    app: ReturnType<typeof createApp>,
    now: number,
    png: Buffer,
    storage: ObjectStorage
  const objects = new Map<string, Buffer>()
  const users: string[] = []
  const password = randomBytes(16).toString('hex') + 'Aa1!'
  let a: Person, b: Person, m: Person, n: Person
  type Person = { id: string; email: string; bearer: string; cookie: string }
  function server(client: Database, store = storage) {
    const verify = createSessionVerifier(client, secret)
    return createApp(config, {
      verifySession: verify,
      accountRouter: createAccountRouter(
        client,
        secret,
        verify,
        config,
        async () => {
          throw Error('No mail')
        },
        store,
      ),
      applicationRouter: createApplicationRouter(client, verify, store, () => now),
      courseRouter: createCourseRouter(client, verify),
    })
  }
  async function login(user: { id: string; email: string }) {
    const r = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: user.email, password })
      .expect(200)
    return {
      id: user.id,
      email: user.email,
      bearer: 'Bearer ' + r.body.data.accessToken,
      cookie: String(r.headers['set-cookie']![0]).split(';')[0]!,
    }
  }
  async function person(role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN') {
    const user = await db.user.create({
      data: {
        email: randomUUID() + '@example.test',
        passwordHash: await hash(password, 4),
        displayName: 'Test',
        role,
        emailVerifiedAt: new Date(),
      },
      select: { id: true, email: true },
    })
    users.push(user.id)
    return login(user)
  }
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!)
    if (
      process.env.NODE_ENV !== 'test' ||
      url.username !== 'brainspace_app' ||
      url.hostname !== '127.0.0.1' ||
      url.port !== '5434' ||
      url.pathname !== '/brainspace_test' ||
      url.search ||
      url.hash ||
      !['postgresql:', 'postgres:'].includes(url.protocol)
    )
      throw Error('Test only')
    db = createDatabase(url.href)
    peer = createDatabase(url.href)
    for (const client of [db, peer])
      expect(await client.$queryRaw`select current_database() as db,current_user as role`).toEqual([
        { db: 'brainspace_test', role: 'brainspace_app' },
      ])
    png = await sharp(
      Buffer.from('<svg width="180" height="100"><text x="20" y="60">TEST</text></svg>'),
    )
      .png()
      .toBuffer()
  })
  beforeEach(async () => {
    now = Date.now()
    storage = {
      put: async (k, v) => {
        if (objects.has(k)) throw Error()
        objects.set(k, v)
      },
      read: async (k) => objects.get(k) ?? null,
      remove: async (k) => {
        objects.delete(k)
      },
    }
    app = server(db)
    ;[a, b, m, n] = await Promise.all([
      person('STUDENT'),
      person('STUDENT'),
      person('ADMIN'),
      person('ADMIN'),
    ])
  })
  afterEach(async () => {
    if (!users.length) return
    const ids = { in: users.splice(0) }
    await db.$transaction([
      db.instructorApplicationEvidence.deleteMany({ where: { application: { applicantId: ids } } }),
      db.instructorApplication.deleteMany({ where: { applicantId: ids } }),
      db.adminAuditLog.deleteMany({ where: { actorId: ids } }),
      db.course.deleteMany({ where: { instructorId: ids } }),
      db.user.deleteMany({ where: { id: ids } }),
    ])
    objects.clear()
  })
  afterAll(async () => {
    await db?.$disconnect()
    await peer?.$disconnect()
  })
  const api = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    actor = a,
    target = app,
  ) => request(target)[method](path).set('Authorization', actor.bearer)
  const create = async (who = a) =>
    String((await api('post', base, who).send(input()).expect(201)).body.data.id)
  const upload = (id: string, version = 1, key: string = randomUUID(), who = a, target = app) =>
    api('post', base + '/' + id + '/evidence', who, target)
      .field('evidenceType', 'DEGREE')
      .field('requestKey', key)
      .field('expectedVersion', String(version))
      .attach('file', png, 'TEST.png')
  const submit = (id: string, v = 2) =>
    api('post', base + '/' + id + '/submit').send({ expectedVersion: v, confirmSubmission: true })
  const withdraw = (id: string, v: number) =>
    api('post', base + '/' + id + '/withdraw').send({ expectedVersion: v, confirmWithdrawal: true })
  const review = (id: string, body = approval, who = m, target = app) =>
    api('post', admin + '/' + id + '/decision', who, target).send(body)
  const account = (update: object) => api('patch', '/api/v1/admin/users/' + a.id, m).send(update)
  const path = (id: string, file: string) => '/' + id + '/evidence/' + file
  const read = (id: string, file: string, actor = a, target = app) =>
    api('get', (actor === m ? admin : base) + path(id, file) + '/content', actor, target)
  const events = () => db.adminAuditLog.count({ where: { targetId: a.id, action: 'ROLE_CHANGED' } })
  const pending = async () => {
    const id = await create()
    const file = String((await upload(id).expect(201)).body.data.id)
    await submit(id).expect(200)
    return { id, file }
  }
  it('IA01 rejects guest, forged fields, wrong role, invalid media, other owners and unsubmitted admin access', async () => {
    await request(app).get(base).expect(401).expect('Cache-Control', 'private, no-store')
    const old = await person('INSTRUCTOR')
    await api('get', base, old).expect(200)
    await api('post', base, old).send(input()).expect(403)
    await api('get', base, m).expect(403)
    await api('get', admin).expect(403)
    await api('get', base + '/invalid').expect(400)
    await api('post', base)
      .send({ ...input(), role: 'INSTRUCTOR' })
      .expect(400)
    await api('post', base).type('text').send('test').expect(415)
    await api('post', base).type('json').send('{').expect(400)
    const data = input(),
      id = applicationId(a.id, data.requestKey)
    const res = await api('post', base).send(data).expect(201)
    expect(res.body.data).toMatchObject({ id, status: 'DRAFT', version: 1 })
    await api('post', base)
      .send({ ...data, education: 'other' })
      .expect(201)
    expect((await api('get', base + '/' + id)).body.data.education).toBe(fields.education)
    await api('get', base + '/' + id, b).expect(404)
    await api('get', admin + '/' + id, m).expect(404)
    await upload(id, 1, randomUUID(), b).expect(404)
    await api('patch', base + '/' + id)
      .send({ expectedVersion: 1, expertise: 'Geometry' })
      .expect(200)
    await api('patch', base + '/' + id)
      .send({ expectedVersion: 1, expertise: 'Logic' })
      .expect(409)
    await submit(id).expect(409)
    await api('post', base + '/' + id + '/submit')
      .send({ expectedVersion: 2 })
      .expect(400)
    const key = randomUUID(),
      file = evidenceId(a.id, id, key)
    await upload(id, 2, key).expect(201)
    await upload(id, 2, key).expect(201)
    await read(id, file, m).expect(404)
    await read(id, file, b).expect(404)
    await read(await create(b), file, b).expect(404)
    const r = await read(id, file)
      .expect(200)
      .expect('Content-Type', 'image/png')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('Cache-Control', 'private, no-store')
    expect(r.headers['content-disposition']).toBe(
      'attachment; filename="evidence-' + file + '.png"',
    )
    expect(r.body).toEqual(objects.get(objectKey(id, file)))
    const dto = await api('get', base + '/' + id)
    expect(dto.text).not.toMatch(
      /email|objectKey|sha256|DELETING|AVAILABLE|TEST.png|password|token|sessionId/i,
    )
    await api('delete', base + path(id, file) + '?expectedVersion=3').expect(204)
    expect(objects.size).toBe(0)
    await read(id, file).expect(404)
    await upload(id, 4, key).expect(409)
  })
  it('IA02 locks snapshot and evidence, separates history, filter and count, leaves Student role intact', async () => {
    const { id, file } = await pending()
    await submit(id).expect(200)
    await db.user.update({ where: { id: a.id }, data: { displayName: 'Rename' } })
    const detail = await api('get', admin + '/' + id, m).expect(200)
    expect(detail.body.data).toMatchObject({
      ...fields,
      status: 'PENDING',
      version: 3,
      applicant: { role: 'STUDENT' },
    })
    await read(id, file, m).expect(200)
    await api('post', base).send(input()).expect(409)
    await api('patch', base + '/' + id)
      .send({ expectedVersion: 3, motivation: 'no' })
      .expect(409)
    await api('delete', base + path(id, file) + '?expectedVersion=3').expect(409)
    await upload(id, 3).expect(409)
    expect((await api('get', base, b)).body.data.pagination.total).toBe(0)
    expect(
      (await api('get', base).query({ status: 'PENDING' }).expect(200)).body.data.pagination.total,
    ).toBe(1)
    expect(
      (await api('get', base).query({ status: 'DRAFT' }).expect(200)).body.data.pagination.total,
    ).toBe(0)
    await api('get', base).send({ applicantId: a.id }).expect(400)
    const queue = await api('get', admin, m).query({ search: 'logic', limit: 1 }).expect(200)
    expect(queue.body.data.items[0].id).toBe(id)
    expect(queue.text).not.toMatch(/education|reviewReason|email|objectKey|motivation/)
    await api('get', admin, m).query({ status: 'DRAFT' }).expect(400)
    await account({ role: 'INSTRUCTOR', status: 'LOCKED' }).expect(409)
    expect(await events()).toBe(0)
    expect(await db.documentChunk.count({ where: { document: { ownerId: a.id } } })).toBe(0)
    expect(await db.aiUsageLog.count({ where: { userId: a.id } })).toBe(0)
    expect(await db.document.count({ where: { ownerId: a.id } })).toBe(0)
    expect(await db.topic.count({ where: { ownerId: a.id } })).toBe(0)
  })
  it('IA03 rejects with reason, permits new application, hides unsubmitted withdrawal and caps rolling creates', async () => {
    const { id } = await pending()
    await review(id, { ...reject, reason: ' ' }).expect(400)
    await review(id, reject).expect(200)
    await review(id, approval).expect(409)
    const res = await api('get', base + '/' + id).expect(200)
    expect(res.body.data.reviewReason).toBe(reject.reason)
    expect(res.body.data.reviewerId).toBeUndefined()
    const next = await create()
    expect(id).not.toBe(next)
    expect((await api('get', base + '/' + next)).body.data.evidence).toEqual([])
    await withdraw(next, 1).expect(200)
    await api('get', admin + '/' + next, m).expect(404)
    const last = await pending()
    await withdraw(last.id, 3).expect(200)
    await review(last.id).expect(409)
    await api('get', admin + '/' + last.id, m).expect(200)
    await api('post', base).send(input()).expect(429)
    expect(await events()).toBe(0)
  })
  it('IA04 commits one audit, revokes every old session, requires real login, allows a course draft and never re-promotes', async () => {
    const second = await login(a),
      { id } = await pending()
    await review(id).expect(200)
    await review(id).expect(200)
    expect(await events()).toBe(1)
    const record = await db.instructorApplication.findUniqueOrThrow({
      where: { id },
      include: { approval: true },
    })
    expect(record.approval).toMatchObject({
      actorId: m.id,
      targetId: a.id,
      beforeRole: 'STUDENT',
      afterRole: 'INSTRUCTOR',
      action: 'ROLE_CHANGED',
    })
    for (const old of [a, second]) {
      await api('get', '/api/v1/users/me', old).expect(401)
      await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', old.cookie)
        .set('Origin', origin)
        .expect(401)
    }
    const fresh = await login(a)
    await api('get', base + '/' + id, fresh).expect(200)
    const course = await api('post', '/api/v1/courses', fresh)
      .send({ title: 'Logic', description: 'Demo', level: 'BEGINNER', category: 'Math' })
      .expect(201)
    expect(course.body.data.status).toBe('DRAFT')
    await account({ role: 'INSTRUCTOR' }).expect(200)
    await api('get', base, fresh).expect(200)
    await account({ role: 'STUDENT' }).expect(200)
    await review(id).expect(200)
    expect(await events()).toBe(2)
    const again = await login(a)
    await create(again)
  })
  it('IA05 serializes two sessions creating the only open row and enforces SQL checks', async () => {
    const alt = await login(a)
    const results = await Promise.all([
      api('post', base).send(input()),
      api('post', base, alt, server(peer)).send(input()),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    const id = results.find((r) => r.status === 201)!.body.data.id
    await expect(
      db.instructorApplication.create({ data: { id: randomUUID(), applicantId: a.id, ...fields } }),
    ).rejects.toMatchObject({ code: 'P2002' })
    for (const data of [
      { version: 0 },
      { submittedAt: new Date() },
      { status: 'APPROVED' as const },
      { withdrawnAt: new Date() },
    ])
      await expect(db.instructorApplication.update({ where: { id }, data })).rejects.toThrow()
    const file = randomUUID()
    await expect(
      db.instructorApplicationEvidence.create({
        data: {
          id: file,
          applicationId: id,
          evidenceType: 'OTHER',
          objectKey: objectKey(id, file),
          sizeBytes: 0,
          mimeType: 'image/png',
          status: 'AVAILABLE',
          sha256: '0'.repeat(64),
        },
      }),
    ).rejects.toThrow()
  })
  it.each(['other admin', 'second approval', 'withdraw', 'lock'])(
    'IA05 fences a competing %s before approval commits',
    async (race) => {
      const { id } = await pending()
      const entered = barrier(),
        resume = barrier(),
        started = barrier()
      const slow = db.$extends({
        query: {
          instructorApplication: {
            async update({ args, query }) {
              const r = await query(args)
              entered.release()
              await resume.wait
              return r
            },
          },
        },
      }) as unknown as Database
      const first = review(id, approval, m, server(slow)).then((r) => r.status)
      await entered.wait
      const rival = peer.$extends({
        query: {
          async $queryRaw({ query, args }) {
            started.release()
            return query(args)
          },
          user: {
            async update({ args, query }) {
              started.release()
              return query(args)
            },
          },
        },
      }) as unknown as Database
      const other = server(rival)
      let second
      try {
        expect(await events()).toBe(0)
        expect((await peer.user.findUniqueOrThrow({ where: { id: a.id } })).role).toBe('STUDENT')
        second = (
          race === 'other admin' || race === 'second approval'
            ? review(id, race === 'second approval' ? approval : reject, n, other)
            : race === 'withdraw'
              ? api('post', base + '/' + id + '/withdraw', a, other).send({
                  expectedVersion: 3,
                  confirmWithdrawal: true,
                })
              : api('patch', '/api/v1/admin/users/' + a.id, n, other).send({ status: 'LOCKED' })
        ).then((r) => r.status)
        await started.wait
      } finally {
        resume.release()
      }
      expect(await first).toBe(200)
      expect(await second).toBe(
        race === 'other admin' || race === 'second approval' ? 409 : race === 'lock' ? 200 : 401,
      )
      expect(await events()).toBe(1)
      expect((await db.instructorApplication.findUniqueOrThrow({ where: { id } })).status).toBe(
        'APPROVED',
      )
    },
  )
  it('IA05 rejects a stale demotion authenticated while the other admin approves', async () => {
    const { id } = await pending()
    const { updatedAt } = await db.user.findUniqueOrThrow({
      where: { id: a.id },
      select: { updatedAt: true },
    })
    const authenticated = barrier(),
      resume = barrier()
    const slow = peer.$extends({
      query: {
        session: {
          async findFirst({ args, query }) {
            const row = await query(args)
            authenticated.release()
            await resume.wait
            return row
          },
        },
      },
    }) as unknown as Database
    const attempt = api('patch', '/api/v1/admin/users/' + a.id, n, server(slow))
      .send({ role: 'STUDENT', expectedUpdatedAt: updatedAt.toISOString() })
      .then((r) => r.status)
    await authenticated.wait
    try {
      await review(id).expect(200)
    } finally {
      resume.release()
    }
    expect(await attempt).toBe(409)
    expect((await peer.user.findUniqueOrThrow({ where: { id: a.id } })).role).toBe('INSTRUCTOR')
    expect(await events()).toBe(1)
  })
  it('IA05 refuses an edit dispatched during submission of the previous snapshot', async () => {
    const id = await create()
    await upload(id).expect(201)
    const entered = barrier(),
      resume = barrier(),
      started = barrier()
    const slow = db.$extends({
      query: {
        instructorApplication: {
          async update({ query, args }) {
            const row = await query(args)
            entered.release()
            await resume.wait
            return row
          },
        },
      },
    }) as unknown as Database
    const rival = peer.$extends({
      query: {
        async $queryRaw({ query, args }) {
          started.release()
          return query(args)
        },
      },
    }) as unknown as Database
    const submitting = api('post', base + '/' + id + '/submit', a, server(slow))
      .send({ expectedVersion: 2, confirmSubmission: true })
      .then((r) => r.status)
    await entered.wait
    const editing = api('patch', base + '/' + id, a, server(rival))
      .send({ expectedVersion: 2, education: 'Stale' })
      .then((r) => r.status)
    try {
      await started.wait
    } finally {
      resume.release()
    }
    expect(await submitting).toBe(200)
    expect(await editing).toBe(409)
    expect((await api('get', base + '/' + id)).body.data).toMatchObject({
      status: 'PENDING',
      education: fields.education,
      version: 3,
    })
  })
  it('IA06 two sessions cannot spend the last 5 MiB twice across processes', async () => {
    const id = await create(),
      second = await login(a)
    const verify = createSessionVerifier(peer, secret)
    const actor = (await verify(a.bearer.slice(7)))!,
      other = (await verify(second.bearer.slice(7)))!
    const bytes = Buffer.alloc(fileLimit)
    const file = (expectedVersion: number) => ({
      bytes,
      expectedVersion,
      mimeType: 'image/png',
      evidenceType: 'DEGREE' as const,
      requestKey: randomUUID(),
    })
    const ready = createEvidenceService(db, storage, () => now)
    const signal = new AbortController().signal
    await ready.upload(actor, id, file(1), signal)
    const entered = barrier(),
      resume = barrier()
    const delayed = createEvidenceService(
      db,
      {
        ...storage,
        put: async (k, v) => {
          entered.release()
          await resume.wait
          await storage.put(k, v)
        },
      },
      () => now,
    )
    const rival = createEvidenceService(peer, storage, () => now)
    const finalUpload = delayed.upload(actor, id, file(2), signal)
    await entered.wait
    try {
      await expect(rival.upload(other, id, file(2), signal)).rejects.toMatchObject({ status: 409 })
    } finally {
      resume.release()
    }
    await finalUpload
    await expect(rival.upload(other, id, file(3), signal)).rejects.toMatchObject({ status: 429 })
    expect(objects.size).toBe(2)
  })
  it.each(['session', 'audit', 'application'])('IA05 rolls back after %s write', async (stage) => {
    const { id, file } = await pending()
    const fail = vi.fn(() => {
      throw Error('Injected')
    })
    const broken = db.$extends({
      query: {
        session: {
          async updateMany({ args, query }) {
            const r = await query(args)
            if (stage === 'session') fail()
            return r
          },
        },
        adminAuditLog: {
          async create({ args, query }) {
            const r = await query(args)
            if (stage === 'audit') fail()
            return r
          },
        },
        instructorApplication: {
          async update({ args, query }) {
            const r = await query(args)
            if (stage === 'application') fail()
            return r
          },
        },
      },
    }) as unknown as Database
    await review(id, approval, m, server(broken)).expect(500)
    expect(fail).toHaveBeenCalledOnce()
    expect(await events()).toBe(0)
    await read(id, file).expect(200)
    expect((await api('get', admin + '/' + id, m)).body.data).toMatchObject({
      status: 'PENDING',
      version: 3,
      applicant: { role: 'STUDENT' },
    })
  })
  it('IA05 rejects a revoked reviewer after auth and refuses locked promotion, permits rejection', async () => {
    const { id } = await pending()
    const hook = db.$extends({
      query: {
        instructorApplication: {
          async findFirst({ args, query }) {
            await peer.session.updateMany({
              where: { userId: m.id },
              data: { revokedAt: new Date() },
            })
            return query(args)
          },
        },
      },
    }) as unknown as Database
    await review(id, approval, m, server(hook)).expect(401)
    await api('patch', '/api/v1/admin/users/' + a.id, n)
      .send({ status: 'LOCKED' })
      .expect(200)
    await review(id, approval, n).expect(409)
    await review(id, reject, n).expect(200)
    await api('get', base).expect(401)
    expect(await events()).toBe(0)
  })
  it('IA05 blocks submit during upload, stale finalize, expired leases and late objects across instances', async () => {
    const id = await create(),
      entered = barrier(),
      finish = barrier(),
      key = randomUUID(),
      file = evidenceId(a.id, id, key)
    const delayed = server(db, {
      ...storage,
      put: async (k, v) => {
        entered.release()
        await finish.wait
        await storage.put(k, v)
      },
    })
    const uploadRequest = upload(id, 1, key, a, delayed).then((r) => r.status)
    await entered.wait
    try {
      await submit(id, 1).expect(409)
      await upload(id, 1, randomUUID(), a, server(peer)).expect(409)
      await upload(id, 1, randomUUID(), a, delayed).expect(429)
      await read(id, file).expect(404)
      now += 180000
      await cleanEvidence(peer, storage, now, a.id)
    } finally {
      finish.release()
    }
    expect(await uploadRequest).toBe(409)
    expect(objects.size).toBe(0)
    await read(id, file).expect(404)
    // A second process crashed after its write with no callback.
    objects.set(objectKey(id, file), png)
    await cleanEvidence(peer, storage, now + day + 1, a.id)
    expect(objects.size).toBe(0)
  })
  it('IA05 fences edit and withdrawal while put is in flight', async () => {
    const id = await create()
    const changed = server(db, {
      ...storage,
      put: async (k, v) => {
        await storage.put(k, v)
        await api('patch', base + '/' + id)
          .send({ expectedVersion: 1, education: 'Edited' })
          .expect(200)
      },
    })
    await upload(id, 1, randomUUID(), a, changed).expect(409)
    const cancelled = server(db, {
      ...storage,
      put: async (k, v) => {
        await storage.put(k, v)
        await withdraw(id, 2).expect(200)
      },
    })
    await upload(id, 2, randomUUID(), a, cancelled).expect(409)
    expect(objects.size).toBe(0)
  })
  it('IA05 tracks failed puts, finalize rollback, failed removal and retry without granting reads', async () => {
    const id = await create()
    const broken = server(db, {
      ...storage,
      put: async (k, v) => {
        await storage.put(k, v)
        throw Error('failure')
      },
    })
    await upload(id, 1, randomUUID(), a, broken).expect(503)
    expect(objects.size).toBe(0)
    const rollback = peer.$extends({
      query: {
        instructorApplication: {
          async update({ args, query }) {
            await query(args)
            throw Error('finalize')
          },
        },
      },
    }) as unknown as Database
    await upload(id, 1, randomUUID(), a, server(rollback)).expect(500)
    expect(objects.size).toBe(0)
    const file = (await upload(id).expect(201)).body.data.id
    const failing = {
      ...storage,
      remove: async () => {
        throw Error('failure')
      },
    }
    await api(
      'delete',
      base + path(id, file) + '?expectedVersion=2',
      a,
      server(peer, failing),
    ).expect(204)
    await read(id, file).expect(404)
    expect(objects.size).toBe(1)
    await cleanEvidence(db, storage, now + 1, a.id)
    expect(objects.size).toBe(0)
  })
  it('IA05 preserves an AVAILABLE object after an ambiguous successful commit', async () => {
    const id = await create(),
      key = randomUUID(),
      file = evidenceId(a.id, id, key)
    let count = 0
    const flaky = new Proxy(db, {
      get(target, p) {
        if (p !== '$transaction') return Reflect.get(target, p)
        return async (fn: (tx: unknown) => Promise<unknown>) => {
          const value = await target.$transaction(fn)
          if (++count === 3) throw Error('lost finalize response')
          return value
        }
      },
    }) as Database
    await upload(id, 1, key, a, server(flaky)).expect(500)
    await read(id, file).expect(200)
    await upload(id, 1, key).expect(201)
    expect(objects.size).toBe(1)
    expect((await api('get', base + '/' + id)).body.data.version).toBe(2)
  })
  it('IA06 verifies integrity, denies a revoked session after slow read and expires only terminal evidence', async () => {
    const { id, file } = await pending()
    for (const bytes of [
      null,
      Buffer.alloc(1),
      Buffer.alloc(objects.get(objectKey(id, file))!.length),
    ])
      await read(id, file, a, server(db, { ...storage, read: async () => bytes })).expect(503)
    const revoked = server(db, {
      ...storage,
      read: async (k, max) => {
        await peer.session.updateMany({ where: { userId: a.id }, data: { revokedAt: new Date() } })
        return storage.read(k, max)
      },
    })
    await read(id, file, a, revoked).expect(401)
    await cleanEvidence(db, storage, now + retention + day, a.id)
    await read(id, file, m).expect(200)
    await review(id, reject).expect(200)
    now += retention
    await read(id, file, m).expect(404)
    await cleanEvidence(db, storage, now, a.id)
    expect(objects.size).toBe(0)
    expect(
      (await db.instructorApplicationEvidence.findUniqueOrThrow({ where: { id: file } })).sha256,
    ).toBeNull()
  })
  it('IA06 expires inactive drafts after 30 days and retains a private withdrawal history', async () => {
    const id = await create()
    await upload(id).expect(201)
    now += retention + day
    await cleanEvidence(db, storage, now, a.id)
    expect((await api('get', base + '/' + id)).body.data.status).toBe('WITHDRAWN')
    await api('get', admin + '/' + id, m).expect(404)
    expect(objects.size).toBe(1)
    await cleanEvidence(db, storage, now + retention, a.id)
    expect(objects.size).toBe(0)
  })
  it('IA06 enforces reserved bytes per application and owner, count, and aborted upload', async () => {
    const verify = createSessionVerifier(db, secret)
    const actor = (await verify(a.bearer.slice(7)))!
    const files = createEvidenceService(db, storage, () => now)
    const bytes = Buffer.alloc(fileLimit)
    const push = (
      id: string,
      version: number,
      signal = new AbortController().signal,
      content = bytes,
    ) =>
      files.upload(
        actor,
        id,
        {
          bytes: content,
          mimeType: 'image/png',
          requestKey: randomUUID(),
          expectedVersion: version,
          evidenceType: 'OTHER',
        },
        signal,
      )
    const one = await create()
    await expect(push(one, 1, AbortSignal.abort())).rejects.toMatchObject({ status: 503 })
    await push(one, 1)
    await push(one, 2)
    await expect(push(one, 3)).rejects.toMatchObject({ status: 429 })
    await withdraw(one, 3).expect(200)
    const two = await create()
    await push(two, 1)
    await push(two, 2)
    await withdraw(two, 3).expect(200)
    const three = await create()
    await expect(push(three, 1)).rejects.toMatchObject({ status: 429 })
    const id = await create(b)
    for (let i = 1; i <= 3; i++) await upload(id, i, randomUUID(), b).expect(201)
    await upload(id, 4, randomUUID(), b).expect(429)
  })
  it('IA06 rejects malformed multipart, unexpected fields, encoding and oversize', async () => {
    const id = await create(),
      url = base + '/' + id + '/evidence'
    await api('post', url).type('text').send('x').expect(415)
    await api('post', url).field('other', '1').attach('file', png, 'test.png').expect(400)
    await api('post', url).field('evidenceType', 'OTHER').field('evidenceType', 'OTHER').expect(400)
    await api('post', url)
      .set('Content-Encoding', 'gzip')
      .attach('file', png, 'test.png')
      .expect(415)
    await api('post', url)
      .attach('file', Buffer.alloc(fileLimit + 1), 'test.png')
      .expect(413)
    await api('post', url)
      .field('evidenceType', 'OTHER')
      .field('requestKey', randomUUID())
      .field('expectedVersion', '1')
      .attach('file', png, 'test.pdf')
      .expect(400)
    expect(objects.size).toBe(0)
  })
})
