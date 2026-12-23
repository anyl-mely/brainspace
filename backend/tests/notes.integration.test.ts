import { randomBytes, randomUUID } from 'node:crypto'
import { SignJWT } from 'jose'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import {
  createSessionVerifier,
  JWT_ISSUER,
  JWT_AUDIENCE,
} from '../src/modules/auth/session-verifier.js'
import type { Role } from '../src/modules/auth/auth.middleware.js'
import { createNotesRouter } from '../src/modules/notes/notes.routes.js'
import { createLibraryRouter } from '../src/modules/library/library.routes.js'
import { markdownBytes } from '../src/modules/notes/notes.schemas.js'
import type { ObjectStorage } from '../src/storage/object-storage.js'

let db: Database
let app: ReturnType<typeof createApp>
const users: string[] = []
const secret = randomBytes(32).toString('hex')
const storage = {
  put: vi.fn<ObjectStorage['put']>(),
  read: vi.fn<ObjectStorage['read']>(),
  remove: vi.fn<ObjectStorage['remove']>(),
}
const source = {
  title: '  Cấu trúc dữ liệu ',
  markdown: '  # Mảng\r\n\n<script>unsafe()</script>\n  ',
}
async function login(role: Role = 'STUDENT') {
  const sid = randomUUID()
  const { id } = await db.user.create({
    data: {
      role,
      email: randomUUID() + '@example.test',
      emailVerifiedAt: new Date(),
      displayName: 'Notes fixture',
      passwordHash: randomUUID(),
      sessions: {
        create: { id: sid, refreshHash: randomUUID(), expiresAt: new Date(Date.now() + 600_000) },
      },
    },
    select: { id: true },
  })
  users.push(id)
  const token = await new SignJWT({ sid })
    .setSubject(id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime('10m')
    .setProtectedHeader({ alg: 'HS256' })
    .sign(new TextEncoder().encode(secret))
  const api = (method: 'get' | 'post' | 'patch' | 'delete', path = '') =>
    request(app)
      [method]('/api/v1/notes' + path)
      .set('Authorization', 'Bearer ' + token)
  const removeSource = (docId: string) =>
    request(app)
      .delete('/api/v1/documents/' + docId)
      .set('Authorization', 'Bearer ' + token)
  return { id, sid, api, removeSource }
}
async function document(ownerId: string) {
  return db.document.create({
    data: {
      ownerId,
      title: 'Bài giảng',
      objectKey: 'documents/' + ownerId + '/' + randomUUID(),
      extractedText: 'private body',
      originalName: 'secret.txt',
      mimeType: 'text/plain',
      sizeBytes: 12,
    },
    select: { id: true, title: true },
  })
}

describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')('Notes on isolated PostgreSQL', () => {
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
    const verify = createSessionVerifier(db, secret)
    app = createApp(readEnv({ NODE_ENV: 'test' }), {
      verifySession: verify,
      notesRouter: createNotesRouter(db, verify),
      libraryRouter: createLibraryRouter(db, verify, storage),
    })
  })
  afterAll(async () => {
    try {
      if (users.length)
        await db.$transaction([
          db.note.deleteMany({ where: { ownerId: { in: users } } }),
          db.document.deleteMany({ where: { ownerId: { in: users } } }),
          db.user.deleteMany({ where: { id: { in: users } } }),
        ])
    } finally {
      await db?.$disconnect()
    }
  })

  it('requires a verified live learner session on every endpoint', async () => {
    const admin = await login('ADMIN')
    const user = await login()
    await db.session.update({
      where: { id: user.sid },
      data: { revokedAt: new Date() },
      select: { id: true },
    })
    const path = '/' + randomUUID()
    for (const [method, url] of [
      ['get', ''],
      ['post', ''],
      ['get', path],
      ['patch', path],
      ['delete', path],
    ] as const) {
      await request(app)
        [method]('/api/v1/notes' + url)
        .expect(401)
      await admin.api(method, url).expect(403)
      await user.api(method, url).expect(401)
    }
  })
  it.each(['STUDENT', 'INSTRUCTOR'] as const)(
    '%s creates, links, edits, unlinks and deletes without deleting the document',
    async (role) => {
      const { api, id } = await login(role)
      const doc = await document(id)
      const response = await api('post')
        .send({ ...source, documentId: doc.id })
        .expect(201)
      expect(response.headers['cache-control']).toContain('no-store')
      const note = response.body.data
      const path = '/' + note.id
      expect(note).toEqual({
        id: expect.any(String),
        title: source.title.trim(),
        markdown: source.markdown,
        documentId: doc.id,
        document: doc,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      })
      expect((await api('get', path).expect(200)).body.data).toEqual(note)
      const edit = (await api('patch', path).send({ title: 'Mới' }).expect(200)).body.data
      expect(edit).toMatchObject({ title: 'Mới', markdown: source.markdown, document: doc })
      expect(Date.parse(edit.updatedAt)).toBeGreaterThan(Date.parse(note.updatedAt))
      const unlinked = (
        await api('patch', path).send({ markdown: '', documentId: null }).expect(200)
      ).body.data
      expect(unlinked).toMatchObject({
        document: null,
        documentId: null,
        title: 'Mới',
        markdown: '',
      })
      await api('patch', path).send({ documentId: doc.id }).expect(200)
      expect((await api('delete', path).expect(204)).text).toBe('')
      await api('get', path).expect(404)
      await api('delete', path).expect(404)
      expect(await db.document.count({ where: { id: doc.id, ownerId: id } })).toBe(1)
    },
  )
  it('hides foreign notes and documents, including on PATCH, and blocks mass assignment', async () => {
    const a = await login()
    const b = await login('INSTRUCTOR')
    const doc = await document(b.id)
    const first = (await a.api('post').send(source).expect(201)).body.data
    const path = '/' + first.id
    await b.api('get', path).expect(404)
    await b.api('patch', path).send({ title: 'bad' }).expect(404)
    await b.api('delete', path).expect(404)
    expect((await b.api('get').expect(200)).body.data.items).toEqual([])
    await a
      .api('post')
      .send({ ...source, documentId: doc.id })
      .expect(404)
    await a.api('patch', path).send({ documentId: doc.id, title: 'bad' }).expect(404)
    await a
      .api('post')
      .send({ ...source, ownerId: b.id })
      .expect(400)
    for (const patch of [{}, { ownerId: b.id }, { documentId: 'abc' }, { extra: 'x' }])
      await a.api('patch', path).send(patch).expect(400)
    expect((await a.api('get', path).expect(200)).body.data).toEqual(first)
    expect(await db.note.count({ where: { ownerId: a.id } })).toBe(1)
  })
  it('enforces strict pagination and a stable updatedAt/id ordering, omitting source in lists', async () => {
    const { id, api } = await login()
    const sameTime = new Date(Date.now() - 60_000)
    const ids = Array.from({ length: 21 }, () => randomUUID())
      .sort()
      .reverse()
    await db.note.createMany({
      data: ids.map((idValue) => ({
        ownerId: id,
        id: idValue,
        title: 'A',
        markdown: 'secret',
        updatedAt: sameTime,
      })),
    })
    const page = (await api('get').expect(200)).body.data
    expect(page.pagination).toEqual({ page: 1, limit: 20, total: 21 })
    expect(page.items.map((row: { id: string }) => row.id)).toEqual(ids.slice(0, 20))
    expect(page.items[0]).not.toHaveProperty('markdown')
    expect((await api('get', '?page=2&limit=20')).body.data.items[0].id).toBe(ids[20])
    await api('patch', '/' + ids[20])
      .send({ title: 'moved' })
      .expect(200)
    expect((await api('get', '?limit=1')).body.data.items[0].id).toBe(ids[20])
    await api('get', '?search=test').expect(400)
    await api('get', '?limit=101').expect(400)
    await api('get', '/invalid').expect(400)
  })
  it('rejects malformed UTF-8, NUL, lone surrogates, oversized text and oversized JSON', async () => {
    const { api, id } = await login()
    const bytes = Buffer.concat([
      Buffer.from('{"title":"a","markdown":"'),
      Buffer.from([0xc3, 0x28]),
      Buffer.from('"}'),
    ])
    // Bypass the JSON serializer so these malformed bytes reach Express unchanged.
    const raw = api('post').type('json')
    raw.write(bytes)
    const bad = await raw.expect(400)
    expect(bad.body.error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'Invalid UTF-8.' })
    for (const markdown of ['\u0000', '\ud800', 'ộ'.repeat(markdownBytes / 3 + 1)])
      await api('post')
        .send({ ...source, markdown })
        .expect(400)
    await api('post')
      .send({ ...source, markdown: 'a'.repeat(102400) })
      .expect(413)
    expect(await db.note.count({ where: { ownerId: id } })).toBe(0)
  })
  it('hides a DELETING source immediately, then keeps title and Markdown after FK SET NULL', async () => {
    const { api, id, removeSource } = await login()
    const doc = await document(id)
    const data = { ...source, documentId: doc.id }
    const note = (await api('post').send(data).expect(201)).body.data
    storage.remove.mockRejectedValueOnce(new Error('fixture failure'))
    await removeSource(doc.id).expect(503)
    await api('post').send(data).expect(404)
    await api('patch', '/' + note.id)
      .send({ documentId: doc.id })
      .expect(404)
    expect((await api('get', '/' + note.id)).body.data).toMatchObject({
      document: null,
      documentId: null,
    })
    expect((await api('get')).body.data.items[0]).toMatchObject({
      document: null,
      documentId: null,
    })
    await removeSource(doc.id).expect(204)
    const stored = await db.note.findFirstOrThrow({
      where: { id: note.id, ownerId: id },
      select: { documentId: true, title: true, markdown: true },
    })
    expect(stored).toEqual({
      title: source.title.trim(),
      markdown: source.markdown,
      documentId: null,
    })
  })
  it('INT-02 T22 detaches only notes still linked to the deleted source', async () => {
    const { id, api, removeSource } = await login()
    const old = await document(id)
    const current = await document(id)
    const create = async (title: string) => {
      const data = { title, markdown: '# ' + title, documentId: old.id }
      return (await api('post').send(data).expect(201)).body.data.id as string
    }
    const kept = await create('Giữ ghi chú')
    const moved = await create('Đổi tài liệu')
    await api('patch', '/' + moved)
      .send({ documentId: current.id })
      .expect(200)

    await removeSource(old.id).expect(204)
    const read = async (key: string) => (await api('get', '/' + key).expect(200)).body.data
    expect(await read(kept)).toMatchObject({
      title: 'Giữ ghi chú',
      markdown: '# Giữ ghi chú',
      documentId: null,
      document: null,
    })
    expect(await read(moved)).toMatchObject({
      title: 'Đổi tài liệu',
      markdown: '# Đổi tài liệu',
      documentId: current.id,
      document: current,
    })
    expect(await db.note.count({ where: { ownerId: id } })).toBe(2)
    expect(await db.document.count({ where: { ownerId: id } })).toBe(1)
  })
  it('serializes concurrent source linking and Library deletion without orphan or duplicate', async () => {
    const { api, id, removeSource } = await login()
    for (let i = 0; i < 4; i++) {
      const doc = await document(id)
      const note = (await api('post').send(source).expect(201)).body.data
      const [link, remove] = await Promise.all([
        api('patch', '/' + note.id).send({ documentId: doc.id }),
        removeSource(doc.id),
      ])
      expect([200, 404]).toContain(link.status)
      expect(remove.status).toBe(204)
      expect((await api('get', '/' + note.id).expect(200)).body.data).toMatchObject({
        documentId: null,
        document: null,
        markdown: source.markdown,
      })
      expect(await db.document.count({ where: { id: doc.id, ownerId: id } })).toBe(0)
    }
    expect(await db.note.count({ where: { ownerId: id } })).toBe(4)
    expect(await db.note.count({ where: { ownerId: id, documentId: { not: null } } })).toBe(0)
  })
})
