import { randomUUID, randomBytes } from 'node:crypto'
import { hash } from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import { createSessionVerifier } from '../src/modules/auth/session-verifier.js'
import { createAccountRouter } from '../src/modules/account/account.routes.js'

import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { vi } from 'vitest'
import { createLibraryRouter } from '../src/modules/library/library.routes.js'
import { retryCleanup } from '../src/modules/library/document-cleanup.js'
import { createLocalObjectStorage, type ObjectStorage } from '../src/storage/object-storage.js'

let root: string, storage: ObjectStorage
let now = Date.now()
const sample = Buffer.from('Tài liệu UTF-8')
const upload = (title: string, ids: string[] = [], token?: string) =>
  api('post', '/documents', token)
    .field('title', title)
    .field('tagIds', JSON.stringify(ids))
    .attach('file', sample, 'private.txt')
const tag = (name: string, token?: string) => api('post', '/tags', token).send({ name })
const grant = async (path: string) =>
  (await api('get', path + '/download').expect(200)).body.data.grant as string
const deliver = (path: string, grant: string, token?: string) =>
  api('post', path + '/content', token).send({ grant })
const users: string[] = []
let db: Database
let app: ReturnType<typeof createApp>
let student: string, instructor: string, admin: string

function api(method: 'get' | 'post' | 'patch' | 'delete', url: string, bearer = student) {
  const req = request(app)[method]('/api/v1' + url)
  return bearer ? req.set('Authorization', bearer) : req
}
describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')(
  'Library on isolated PostgreSQL',
  () => {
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
      root = await mkdtemp(join(tmpdir(), 'brainspace-library-'))
      storage = createLocalObjectStorage(root)
      app = createApp(config, {
        verifySession,
        accountRouter: createAccountRouter(db, secret, verifySession, config),
        libraryRouter: createLibraryRouter(db, verifySession, storage, () => now),
      })
      const password = randomBytes(16).toString('hex') + 'Aa1!'
      const passwordHash = await hash(password, 10)
      async function login(role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN') {
        const email = randomUUID() + '@example.test'
        const user = await db.user.create({
          data: {
            email,
            displayName: 'Library test',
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
        if (users.length) {
          const owner = { ownerId: { in: users } }
          await db.$transaction([
            db.conversation.deleteMany({ where: owner }),
            db.note.deleteMany({ where: owner }),
            db.quizAttempt.deleteMany({ where: { userId: { in: users } } }),
            db.quiz.deleteMany({ where: owner }),
            db.flashcardDeck.deleteMany({ where: owner }),
            db.topic.deleteMany({ where: owner }),
            db.document.deleteMany({ where: owner }),
            db.tag.deleteMany({ where: owner }),
            db.user.deleteMany({ where: { id: { in: users } } }),
          ])
        }
      } finally {
        await db.$disconnect()
        if (root) await rm(root, { force: true, recursive: true })
      }
    })
    it('guards all endpoints before upload, denies ADMIN and prevents mass assignment', async () => {
      for (const [method, path] of [
        ['post', '/documents'],
        ['get', '/documents'],
        ['get', '/documents/id'],
        ['patch', '/documents/id'],
        ['delete', '/documents/id'],
        ['get', '/documents/id/download'],
        ['post', '/documents/id/content'],
        ['post', '/documents/id/retry'],
        ['get', '/tags'],
        ['post', '/tags'],
        ['patch', '/tags/id'],
        ['delete', '/tags/id'],
      ] as const) {
        await api(method, path, '').expect(401)
        await api(method, path, admin).expect(403)
      }
      await upload('no auth', [], '').expect(401)
      await api('get', '/documents?ownerId=' + users[0]).expect(400)
      await api('post', '/tags').send({ name: 'Tag', role: 'ADMIN' }).expect(400)
      await api('post', '/documents/' + randomUUID() + '/retry').expect(404)
    })
    it('enforces tag uniqueness under concurrent creation and keeps files across tag deletion', async () => {
      const responses = await Promise.all(
        ['  WEB   Dev ', 'Ｗeb dev', 'web Dev'].map((name) => tag(name)),
      )
      expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409])
      const id = responses.find((r) => r.status === 201)!.body.data.id
      const other = (await tag('Web Dev', instructor).expect(201)).body.data.id
      const another = (await tag('Another').expect(201)).body.data.id
      await api('patch', '/tags/' + id)
        .send({ name: 'another' })
        .expect(409)
      await api('patch', '/tags/' + id)
        .send({ name: ' Front   End ' })
        .expect(200)
      expect((await api('get', '/tags?search=front%20end')).body.data.items).toMatchObject([
        { id, name: 'Front End' },
      ])
      await api('patch', '/tags/' + id, instructor)
        .send({ name: 'Foreign' })
        .expect(404)
      await api('delete', '/tags/' + id, instructor).expect(404)
      await api('get', '/documents?tagId=' + id, instructor).expect(404)
      const cleanup = vi.spyOn(storage, 'remove')
      await upload('foreign', [other]).expect(404)
      expect(cleanup).toHaveBeenCalledTimes(1)
      cleanup.mockRestore()
      const {
        body: { data },
      } = await upload('Ở đây 100%_A', [id]).expect(201)
      expect(data).toMatchObject({
        sizeBytes: sample.length,
        tags: [{ id, name: 'Front End' }],
        status: 'UPLOADED',
        extractedText: null,
      })
      for (const key of ['ownerId', 'objectKey', 'path']) expect(data).not.toHaveProperty(key)
      const path = '/documents/' + data.id
      await api('patch', path)
        .send({ tagIds: [other] })
        .expect(404)
      await api('patch', path).send({ objectKey: 'abc' }).expect(400)
      const filtered = await api('get', '/documents')
        .query({ type: 'txt', search: '100%_a', status: 'UPLOADED', tagId: id })
        .expect(200)
      expect(filtered.body.data.items).toHaveLength(1)
      expect(filtered.body.data.items[0]).not.toHaveProperty('extractedText')
      expect((await api('get', '/documents?type=pdf&tagId=' + id)).body.data.items).toEqual([])
      await api('patch', path).send({ title: 'Updated', tagIds: [] }).expect(200)
      expect((await api('get', path)).body.data.tags).toEqual([])
      await api('patch', path)
        .send({ tagIds: [another] })
        .expect(200)
      await api('delete', '/tags/' + another).expect(204)
      expect((await api('get', path)).body.data).toMatchObject({ title: 'Updated', tags: [] })
      expect((await api('delete', path).expect(204)).text).toBe('')
    })
    it('orders identical timestamps by descending UUID, pages and escapes literal search', async () => {
      const ownerId = users[0]!
      const createdAt = new Date()
      const rows = Array.from({ length: 22 }, () => ({
        ownerId,
        id: randomUUID(),
        createdAt,
        title: 'Tie%_X',
        objectKey: 'documents/' + ownerId + '/' + randomUUID(),
        originalName: 'x.txt',
        mimeType: 'text/plain',
        sizeBytes: 1,
      }))
      await db.document.createMany({ data: rows })
      const ids = rows
        .map((r) => r.id)
        .sort()
        .reverse()
      for (const page of [1, 2, 3]) {
        const {
          body: { data },
        } = await api('get', '/documents')
          .query({ search: 'tie%_', page, sort: 'createdAt:desc' })
          .expect(200)
        expect(data.pagination).toEqual({ page, limit: 20, total: 22 })
        expect(data.items.map((r: { id: string }) => r.id)).toEqual(
          ids.slice((page - 1) * 20, page * 20),
        )
      }
      expect((await api('get', '/documents?search=tie', instructor)).body.data.items).toEqual([])
      await db.document.deleteMany({ where: { ownerId, id: { in: ids } } })
    })
    it('delivers real private PDF bytes only for the active owner, time and document', async () => {
      const bytes = await readFile(
        new URL(
          '../../spikes/rag-provider/fixtures/documents/react-fundamentals.pdf',
          import.meta.url,
        ),
      )
      const {
        body: { data },
      } = await api('post', '/documents', instructor)
        .field('title', 'PDF')
        .attach('file', bytes, 'safe.pdf')
        .expect(201)
      const path = '/documents/' + data.id
      for (const [method, url] of [
        ['get', path],
        ['patch', path],
        ['delete', path],
        ['get', path + '/download'],
      ] as const)
        await api(method, url)
          .send(method === 'patch' ? { title: 'Other' } : undefined)
          .expect(404)
      const token = (await api('get', path + '/download', instructor)).body.data.grant
      await deliver(path, token).expect(404)
      const tampered = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0')
      await deliver(path, tampered, instructor).expect(404)
      await deliver(path, 'malformed', instructor).expect(400)
      const response = await deliver(path, token, instructor).expect(200)
      expect(response.body).toEqual(bytes)
      expect(response.headers).toMatchObject({
        'content-type': 'application/pdf',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      })
      expect(response.headers['content-disposition']).toMatch(
        /^attachment; filename="document-[a-f\d-]+\.pdf"$/,
      )
      now += 60000
      await deliver(path, token, instructor).expect(409)
      const refreshed = (await api('get', path + '/download', instructor)).body.data.grant
      await api('delete', path, instructor).expect(204)
      await deliver(path, refreshed, instructor).expect(404)
    }, 20000)
    it('handles storage faults and rechecks DELETING after a racing read', async () => {
      const put = vi.spyOn(storage, 'put').mockRejectedValueOnce(Error('private failure'))
      const res = await upload('Failure').expect(503)
      expect(res.text).not.toContain('private failure')
      put.mockRestore()
      const {
        body: { data },
      } = await upload('Race').expect(201)
      const path = '/documents/' + data.id
      const token = await grant(path)
      const read = vi.spyOn(storage, 'read').mockRejectedValueOnce(Error('down'))
      await deliver(path, token).expect(503)
      expect((await deliver(path, token).expect(200)).text).toBe(sample.toString())
      read.mockImplementationOnce(async () => {
        await api('delete', path).expect(204)
        return sample
      })
      await deliver(path, token).expect(404)
      read.mockRestore()
    })
    it('finishes an interrupted DB delete even when the private file is already gone', async () => {
      const {
        body: { data },
      } = await upload('Restart').expect(201)
      const path = '/documents/' + data.id
      const finalDelete = vi
        .spyOn(db.document, 'deleteMany')
        .mockRejectedValueOnce(Error('db unavailable'))
      try {
        expect((await api('delete', path).expect(503)).body.error.code).toBe('CLEANUP_PENDING')
      } finally {
        finalDelete.mockRestore()
      }
      await api('get', path).expect(404)
      const row = await db.document.findUniqueOrThrow({ where: { id: data.id } })
      expect(row.status).toBe('DELETING')
      expect(await storage.read(row.objectKey, 100)).toBeNull()
      await api('delete', path).expect(204)
      await api('delete', path).expect(404)
    })
    it('revokes immediately, scrubs citations, retries cleanup and preserves independent resources', async () => {
      const ownerId = users[0]!
      const {
        body: { data },
      } = await upload('Source').expect(201)
      const documentId = data.id
      const path = '/documents/' + documentId
      const token = await grant(path)
      const source = { ownerId, documentId, title: 'Source fixture' }
      const row = await db.document.update({
        where: { id: documentId },
        data: {
          extractedText: 'text fixture',
          chunks: {
            create: {
              chunkIndex: 0,
              segmentIndex: 0,
              startOffset: 0,
              endOffset: 3,
              content: 'abc',
            },
          },
        },
        select: { objectKey: true, chunks: { select: { id: true } } },
      })
      expect((await api('get', path)).body.data.extractedText).toBe('text fixture')
      const note = await db.note.create({ data: { ...source, markdown: 'keep' } })
      const quiz = await db.quiz.create({
        data: {
          ...source,
          difficulty: 'BEGINNER',
          attempts: { create: { userId: ownerId, snapshotJson: { title: 'attempt' } } },
        },
      })
      const topic = await db.topic.create({
        data: { ownerId, label: 'Tag', normalizedName: 'tag' },
      })
      const deck = await db.flashcardDeck.create({
        data: { ...source, cards: { create: { topicId: topic.id, front: 'front', back: 'back' } } },
      })
      const conv = await db.conversation.create({
        data: {
          ...source,
          messages: {
            create: {
              sender: 'ASSISTANT',
              body: 'History',
              citationsJson: [{ documentId, chunkId: row.chunks[0]!.id, quote: 'abc' }],
            },
          },
        },
      })
      const remove = vi.spyOn(storage, 'remove').mockRejectedValueOnce(Error('down'))
      expect((await api('delete', path).expect(503)).body.error.code).toBe('CLEANUP_PENDING')
      expect((await db.document.findUniqueOrThrow({ where: { id: documentId } })).status).toBe(
        'DELETING',
      )
      await api('get', path).expect(404)
      await api('patch', path).send({ title: 'X' }).expect(404)
      await api('get', path + '/download').expect(404)
      await deliver(path, token).expect(404)
      expect((await api('get', '/documents?search=Source')).body.data.items).toEqual([])
      expect(
        (await db.message.findFirstOrThrow({ where: { conversationId: conv.id } })).citationsJson,
      ).toEqual([{ available: false }])
      remove.mockRestore()
      await retryCleanup(db, storage, ownerId)
      await retryCleanup(db, storage, ownerId)
      expect(await storage.read(row.objectKey, 100)).toBeNull()
      expect(await db.documentChunk.count({ where: { documentId } })).toBe(0)
      expect(await db.document.count({ where: { id: documentId } })).toBe(0)
      expect(await db.note.findUnique({ where: { id: note.id } })).toMatchObject({
        documentId: null,
        markdown: 'keep',
      })
      expect(
        await db.quiz.findUnique({ where: { id: quiz.id }, include: { attempts: true } }),
      ).toMatchObject({ documentId: null, attempts: [{ userId: ownerId }] })
      expect(
        await db.flashcardDeck.findUnique({ where: { id: deck.id }, include: { cards: true } }),
      ).toMatchObject({ documentId: null, cards: [{ front: 'front' }] })
      expect(
        await db.conversation.findUnique({ where: { id: conv.id }, include: { messages: true } }),
      ).toMatchObject({
        documentId: null,
        messages: [{ body: 'History', citationsJson: [{ available: false }] }],
      })
    })
  },
)
