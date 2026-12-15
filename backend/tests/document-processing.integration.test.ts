import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'
import { createLibraryRouter } from '../src/modules/library/library.routes.js'
import { deleteDocument, retryCleanup } from '../src/modules/library/document-cleanup.js'
import {
  processNextDocument,
  recoverExtractions,
  startDocumentWorker,
} from '../src/modules/library/document-worker.js'
import { createLocalObjectStorage, type ObjectStorage } from '../src/storage/object-storage.js'
import { testPdf } from './pdf-fixture.js'

let db: Database, root: string, storage: ObjectStorage, app: ReturnType<typeof createApp>
let owner: AuthIdentity, other: AuthIdentity
const users: string[] = []
const source = Buffer.from('Tiếng Việt 😀\r\n'.repeat(65))

async function upload(bytes = source, name = 'file.txt'): Promise<string> {
  const {
    body: { data },
  } = await request(app)
    .post('/api/v1/documents')
    .set('Authorization', 'Bearer owner')
    .field('title', 'Test')
    .attach('file', bytes, name)
    .expect(201)
  expect(data).toMatchObject({
    status: 'UPLOADED',
    processingAttempts: 0,
    chunkCount: 0,
    extractedText: null,
    canRetry: false,
  })
  return data.id
}
const path = (id: string) => '/api/v1/documents/' + id
const get = (id: string) => request(app).get(path(id)).set('Authorization', 'Bearer owner')
const retry = (id: string, token = 'owner') =>
  request(app)
    .post(path(id) + '/retry')
    .set('Authorization', 'Bearer ' + token)
const run = (objects = storage) => processNextDocument(db, objects, owner.id)
const row = (id: string) =>
  db.document.findUniqueOrThrow({
    where: { id },
    include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
  })
const broken = async () => {
  throw Error('sensitive storage error')
}
function pauseRead() {
  let release!: (bytes: Buffer) => void
  let signal!: () => void
  const wait = new Promise<Buffer>((resolve) => {
    release = resolve
  })
  const started = new Promise<void>((resolve) => {
    signal = resolve
  })
  const objects = {
    ...storage,
    read: async () => {
      signal()
      return wait
    },
  }
  return { objects, started, release }
}

async function expire(id: string) {
  await db.document.update({ where: { id }, data: { processingStartedAt: new Date(0) } })
}

// Test-only consumer of the #25 contract. No SDK, provider, API keys or runtime READY path.
async function simulateIndexing(id: string, embed: (inputs: string[]) => number[][]) {
  const doc = await row(id)
  expect(doc).toMatchObject({ status: 'PROCESSING', processingStartedAt: null })
  expect(doc.extractedText).toBeTruthy()
  expect(doc.chunks.length).toBeGreaterThan(1)
  const inputs = doc.chunks.map((c) => c.content)
  expect(inputs.length).toBeLessThanOrEqual(4)
  const vectors = embed(inputs)
  const valid =
    vectors.length === inputs.length &&
    vectors.every((v) => v.length === 768 && v.every(Number.isFinite) && Math.hypot(...v) > 0)
  await db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<unknown[]>`SELECT id FROM documents
      WHERE id=${id}::uuid AND owner_id=${owner.id}::uuid AND status='PROCESSING'
        AND processing_attempts=${doc.processingAttempts} AND extracted_text IS NOT NULL FOR UPDATE`
    expect(locked).toHaveLength(1)
    if (valid) {
      for (const [i, c] of doc.chunks.entries()) {
        expect(
          await tx.$executeRaw`UPDATE document_chunks SET embedding=${JSON.stringify(vectors[i])}::vector,
          embedding_model='mock', embedding_format_version='test-v1'
          WHERE id=${c.id}::uuid AND document_id=${id}::uuid`,
        ).toBe(1)
      }
    }
    await tx.document.update({
      where: { id },
      data: valid ? { status: 'READY' } : { status: 'FAILED', failureReason: 'EMBEDDING_FAILED' },
    })
  })
}

describe.skipIf(process.env.BRAINSPACE_RUN_DB_TESTS !== '1')(
  'Document processing on isolated PostgreSQL',
  () => {
    beforeAll(async () => {
      const url = new URL(process.env.DATABASE_URL ?? '')
      if (
        process.env.NODE_ENV !== 'test' ||
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        url.host !== '127.0.0.1:5434' ||
        url.pathname !== '/brainspace_test' ||
        url.username !== 'brainspace_app' ||
        url.search ||
        url.hash
      )
        throw Error('Isolated test database required')
      db = createDatabase(url.href)
      expect(await db.$queryRaw`SELECT current_database() AS db,current_user AS role`).toEqual([
        { db: 'brainspace_test', role: 'brainspace_app' },
      ])
      root = await mkdtemp(join(tmpdir(), 'brainspace-processing-'))
      storage = createLocalObjectStorage(root)
      async function actor(role: 'STUDENT' | 'INSTRUCTOR') {
        const user = await db.user.create({
          data: {
            role,
            email: randomUUID() + '@example.test',
            displayName: 'Processing fixture',
            passwordHash: randomUUID(),
            emailVerifiedAt: new Date(),
            sessions: {
              create: { refreshHash: randomUUID(), expiresAt: new Date(Date.now() + 3600000) },
            },
          },
          select: { id: true, sessions: { select: { id: true } } },
        })
        users.push(user.id)
        return { id: user.id, role, sessionId: user.sessions[0]!.id }
      }
      owner = await actor('STUDENT')
      other = await actor('INSTRUCTOR')
      app = createApp(readEnv({ NODE_ENV: 'test' }), {
        libraryRouter: createLibraryRouter(
          db,
          async (token) => (token === 'owner' ? owner : other),
          storage,
        ),
      })
    })
    afterEach(async () => {
      if (users.length) await db.document.deleteMany({ where: { ownerId: { in: users } } })
    })
    afterAll(async () => {
      try {
        if (users.length) await db.user.deleteMany({ where: { id: { in: users } } })
      } finally {
        await db?.$disconnect()
        if (root) await rm(root, { recursive: true, force: true })
      }
    })

    it('excludes earlier uploads from both claim and recovery during local acceptance', async () => {
      const old = await upload()
      const stale = await upload()
      await db.document.updateMany({
        where: { id: { in: [old, stale] } },
        data: { createdAt: new Date(0) },
      })
      await db.document.update({
        where: { id: stale },
        data: { status: 'PROCESSING', processingStartedAt: new Date(0) },
      })
      const fresh = await upload()
      const stop = startDocumentWorker(db, storage, owner.id, new Date(1000))
      try {
        await vi.waitFor(async () => expect((await row(fresh)).chunks.length).toBeGreaterThan(0))
      } finally {
        await stop()
      }
      expect(await row(old)).toMatchObject({
        status: 'UPLOADED',
        processingAttempts: 0,
        chunks: [],
      })
      expect(await row(stale)).toMatchObject({ status: 'PROCESSING', failureReason: null })
    })

    it('skips a row locked by a concurrent transaction and admits only one competing claim', async () => {
      const id = await upload()
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM documents WHERE id=${id}::uuid FOR UPDATE`
        expect(await run()).toBe(false)
      })
      const read = vi.fn(storage.read)
      const outcomes = await Promise.all([run({ ...storage, read }), run({ ...storage, read })])
      expect(outcomes.sort()).toEqual([false, true])
      expect(read).toHaveBeenCalledTimes(1)
      expect((await row(id)).processingAttempts).toBe(1)
    })
    it('aborts a hung storage read and accepts an explicit retry without a late write', async () => {
      const id = await upload()
      const gate = pauseRead()
      let signal: AbortSignal | undefined
      await run({
        ...storage,
        read: async (_key, _limit, abort) => {
          signal = abort
          return gate.objects.read()
        },
      })
      expect(signal?.aborted).toBe(true)
      expect(await row(id)).toMatchObject({
        status: 'FAILED',
        failureReason: 'PROCESSING_TIMEOUT',
        chunks: [],
      })
      await retry(id).expect(202)
      gate.release(source)
      expect(await row(id)).toMatchObject({ status: 'UPLOADED', extractedText: null, chunks: [] })
    }, 20000)

    it('claims once, lets another worker advance, and persists complete ordered text and chunks', async () => {
      const id = await upload()
      const gate = pauseRead()
      const pending = run(gate.objects)
      await gate.started
      try {
        expect(await row(id)).toMatchObject({
          status: 'PROCESSING',
          processingAttempts: 1,
          extractedText: null,
          chunks: [],
        })
        expect(await run()).toBe(false)
        await retry(id).expect(409)
        await request(app)
          .patch(path(id))
          .set('Authorization', 'Bearer owner')
          .send({ title: 'Renamed' })
          .expect(200)
        const next = await upload()
        expect(await run()).toBe(true)
        expect((await row(next)).chunks.length).toBeGreaterThan(0)
      } finally {
        gate.release(source)
        await pending
      }
      const doc = await row(id)
      expect(doc).toMatchObject({
        status: 'PROCESSING',
        extractedText: source.toString().trim().replaceAll('\r', ''),
        processingStartedAt: null,
      })
      expect(doc.chunks.length).toBeGreaterThan(1)
      for (const [i, c] of doc.chunks.entries()) {
        expect(c).toMatchObject({
          chunkIndex: i,
          pageStart: null,
          pageEnd: null,
          embeddingModel: null,
          embeddingFormatVersion: null,
        })
        expect(doc.extractedText!.slice(c.startOffset, c.endOffset)).toBe(c.content)
      }
      expect(await recoverExtractions(db, owner.id)).toBe(0)
      expect(await run()).toBe(false)
      const list = await request(app)
        .get('/api/v1/documents')
        .set('Authorization', 'Bearer owner')
        .expect(200)
      expect(list.body.data.items[0].chunkCount).toBeGreaterThan(0)
      expect(list.text).not.toMatch(/objectKey|extractedText|failureReason|processingStartedAt/)
    })

    it('persists PDF page gaps and fails closed on a scanned PDF without dropping the original', async () => {
      const id = await upload(testPdf(['One', '', 'Three']), 'text.pdf')
      await run()
      expect(await row(id)).toMatchObject({
        status: 'PROCESSING',
        extractedText: 'One\n\nThree',
        chunks: [{ pageStart: 1 }, { pageStart: 3 }],
      })
      const scan = testPdf([null])
      const failed = await upload(scan, 'scan.pdf')
      await run()
      expect((await get(failed).expect(200)).body.data).toMatchObject({
        status: 'FAILED',
        failureCode: 'UNSUPPORTED_SCANNED_PDF',
        canRetry: true,
        chunkCount: 0,
      })
      expect(await storage.read((await row(failed)).objectKey, scan.length)).toEqual(scan)
    }, 30000)

    it('serializes owner retries, clears incomplete chunks, limits attempts and hides raw errors', async () => {
      const id = await upload()
      await retry(id).expect(409)
      await run({ ...storage, read: broken })
      await retry(id, 'other').expect(404)
      await retry(id).send({ ownerId: other.id }).expect(400)
      await retry(id).type('form').send({ ownerId: other.id }).expect(400)
      await retry(id).query({ ownerId: owner.id }).expect(400)
      expect((await row(id)).failureReason).toBe('STORAGE_UNAVAILABLE')
      await db.document.update({
        where: { id },
        data: {
          failureReason: 'private debug error',
          chunks: {
            create: { chunkIndex: 0, segmentIndex: 0, startOffset: 0, endOffset: 1, content: 'x' },
          },
        },
      })
      const failure = await get(id).expect(200)
      expect(failure.body.data.failureCode).toBe('PROCESSING_FAILED')
      expect(failure.text).not.toMatch(/private debug|failureReason|objectKey/)
      const responses = await Promise.all([retry(id), retry(id)])
      expect(responses.map((x) => x.status).sort()).toEqual([202, 409])
      expect(await row(id)).toMatchObject({ status: 'UPLOADED', chunks: [], failureReason: null })
      await run({ ...storage, read: broken })
      await retry(id).expect(202)
      await run({ ...storage, read: broken })
      expect((await get(id)).body.data).toMatchObject({
        processingAttempts: 3,
        canRetry: false,
        status: 'FAILED',
      })
      expect((await retry(id).expect(409)).body.error.code).toBe('PROCESSING_LIMIT_REACHED')
      expect(await run()).toBe(false)
      expect(await storage.read((await row(id)).objectKey, source.length)).toEqual(source)
    })

    it('simulates failure, partial results and complete embedding without re-extraction or duplicate IDs', async () => {
      const id = await upload()
      await run()
      const original = (await row(id)).chunks
      const vector = Array(768).fill(0.1)
      for (const output of [[], [vector]]) {
        await simulateIndexing(id, () => output)
        expect((await get(id)).body.data).toMatchObject({
          status: 'FAILED',
          failureCode: 'EMBEDDING_FAILED',
        })
        const resumed = (await retry(id).expect(202)).body.data
        expect(resumed).toMatchObject({
          status: 'PROCESSING',
          chunkCount: original.length,
          canRetry: false,
        })
        expect((await row(id)).chunks).toEqual(original)
        expect(await run()).toBe(false)
      }
      await simulateIndexing(id, (inputs) => inputs.map(() => vector))
      expect(await row(id)).toMatchObject({ status: 'READY', processingAttempts: 3 })
      const stored = await db.$queryRaw<
        unknown[]
      >`SELECT id FROM document_chunks WHERE document_id=${id}::uuid
      AND embedding IS NOT NULL AND embedding_model='mock' AND embedding_format_version='test-v1' ORDER BY chunk_index`
      expect(stored).toEqual(original.map(({ id }) => ({ id })))
      await retry(id).expect(409)
    })

    it('recovers at most 20 expired or missing leases per pass and leaves live work alone', async () => {
      const ownerId = owner.id
      await db.document.createMany({
        data: Array.from({ length: 21 }, (_, i) => ({
          ownerId,
          objectKey: 'documents/' + ownerId + '/' + randomUUID(),
          title: 'Interrupted extraction',
          originalName: 'fixture.txt',
          mimeType: 'text/plain',
          sizeBytes: source.length,
          status: 'PROCESSING' as const,
          processingAttempts: 1,
          processingStartedAt: i === 0 ? null : new Date(0),
        })),
      })
      const live = await upload()
      await db.$executeRaw`UPDATE documents SET status='PROCESSING', processing_attempts=1,
        processing_started_at=clock_timestamp() WHERE id=${live}::uuid`
      expect(await recoverExtractions(db, ownerId)).toBe(20)
      expect(await recoverExtractions(db, ownerId)).toBe(1)
      expect(await recoverExtractions(db, ownerId)).toBe(0)
      expect(await row(live)).toMatchObject({ status: 'PROCESSING', failureReason: null })
      expect(
        await db.document.count({
          where: { ownerId, status: 'FAILED', failureReason: 'PROCESSING_TIMEOUT' },
        }),
      ).toBe(21)
    })

    it('recovers stale extraction on worker restart and fences a late result after retry', async () => {
      const id = await upload()
      const gate = pauseRead()
      const old = run(gate.objects)
      await gate.started
      await expire(id)
      const stop = startDocumentWorker(db, storage, owner.id)
      try {
        await vi.waitFor(async () =>
          expect(await row(id)).toMatchObject({
            status: 'FAILED',
            failureReason: 'PROCESSING_TIMEOUT',
          }),
        )
      } finally {
        await stop()
      }
      await retry(id).expect(202)
      const restart = startDocumentWorker(db, storage, owner.id)
      try {
        await vi.waitFor(async () => expect((await row(id)).chunks.length).toBeGreaterThan(0))
      } finally {
        await restart()
      }
      gate.release(Buffer.alloc(source.length, 65))
      await old
      expect(await row(id)).toMatchObject({
        status: 'PROCESSING',
        processingAttempts: 2,
        extractedText: source.toString().trim().replaceAll('\r', ''),
      })
    })
    it('discards an expired lease even before recovery and drains an active job on shutdown', async () => {
      const id = await upload()
      const gate = pauseRead()
      const stop = startDocumentWorker(db, gate.objects, owner.id)
      await gate.started
      await expire(id)
      const next = await upload()
      const drained = stop()
      gate.release(source)
      await drained
      expect(await row(id)).toMatchObject({ chunks: [], extractedText: null, status: 'PROCESSING' })
      expect((await row(next)).status).toBe('UPLOADED')
      expect(await recoverExtractions(db, owner.id)).toBe(1)
    })
    it.each([false, true])(
      'cannot revive deleted or DELETING rows (cleanup pending %s)',
      async (pending) => {
        const id = await upload()
        const gate = pauseRead()
        const work = run(gate.objects)
        await gate.started
        try {
          if (pending) {
            await expect(
              deleteDocument(db, { ...storage, remove: broken }, owner, id),
            ).rejects.toMatchObject({ code: 'CLEANUP_PENDING' })
            expect((await row(id)).status).toBe('DELETING')
          } else await deleteDocument(db, storage, owner, id)
        } finally {
          gate.release(source)
          await work
        }
        expect(await run()).toBe(false)
        expect(await recoverExtractions(db, owner.id)).toBe(0)
        await retry(id).expect(404)
        await get(id).expect(404)
        expect(await db.documentChunk.count({ where: { documentId: id } })).toBe(0)
        await retryCleanup(db, storage, owner.id)
        expect(await db.document.count({ where: { id } })).toBe(0)
      },
    )
  },
)
