import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { it, expect, vi } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import type { Database } from '../src/database/client.js'
import { validateFile, MAX_BYTES } from '../src/modules/library/upload.js'
import { createLibraryService } from '../src/modules/library/library.service.js'
import { managedKey } from '../src/modules/library/document-cleanup.js'
import { createLibraryRouter } from '../src/modules/library/library.routes.js'
import { documentQuery, metadata, tagBody } from '../src/modules/library/library.schemas.js'

const txt = { mimeType: 'text/plain', originalName: 'test.txt' }
const pdf = { mimeType: 'application/pdf', originalName: 'test.pdf' }
const actor = { id: randomUUID(), sessionId: randomUUID(), role: 'STUDENT' as const }
function fixture(pages: number) {
  const kids = Array.from({ length: pages }, (_, i) => i + 3 + ' 0 R')
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages + ' /Kids [' + kids.join(' ') + '] >>',
    ...kids.map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> >>'),
  ]
  let text = '%PDF-1.7\n'
  const refs = ['0000000000 65535 f \n']
  for (const [i, obj] of objs.entries()) {
    refs.push(String(text.length).padStart(10, '0') + ' 00000 n \n')
    text += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  const start = text.length
  return Buffer.from(
    text +
      'xref\n0 ' +
      refs.length +
      '\n' +
      refs.join('') +
      'trailer\n<< /Size ' +
      refs.length +
      ' /Root 1 0 R >>\nstartxref\n' +
      start +
      '\n%%EOF\n',
  )
}
it('checks structural PDF page limits without extraction', async () => {
  await validateFile(pdf, fixture(100))
  await expect(validateFile(pdf, fixture(101))).rejects.toMatchObject({ code: 'INVALID_PDF' })
  await expect(
    validateFile(pdf, Buffer.from('%PDF-1.7\nxref\nstartxref\n9\n%%EOF')),
  ).rejects.toMatchObject({ code: 'INVALID_PDF' })
}, 30000)
it('validates UTF-8 including the exact 10 MiB boundary', async () => {
  await validateFile(txt, Buffer.alloc(MAX_BYTES, 65))
  await validateFile(txt, Buffer.from('\uFEFFĐồ thị\n'))
  for (const data of [
    Buffer.alloc(0),
    Buffer.from([0xc3, 0x28]),
    Buffer.from(' \r\t\n'),
    Buffer.from('a\0b'),
    Buffer.from('%PDF-1.5'),
  ])
    await expect(validateFile(txt, data)).rejects.toMatchObject({ status: 400 })
  await expect(validateFile(pdf, Buffer.from('abc'))).rejects.toMatchObject({ status: 400 })
  await expect(validateFile({ ...pdf, originalName: 'x.txt' }, fixture(1))).rejects.toMatchObject({
    status: 415,
  })
})
it('rejects malformed multipart, duplicate parts, unsupported types and oversize before storage', async () => {
  const db = {} as Database
  const storage = { put: vi.fn(), remove: vi.fn(), read: vi.fn() }
  const app = createApp(readEnv({ NODE_ENV: 'test' }), {
    libraryRouter: createLibraryRouter(db, async () => actor, storage),
  })
  const post = () => request(app).post('/api/v1/documents').set('Authorization', 'Bearer test')
  const data = Buffer.from('input')
  await post().send({}).expect(415)
  await post().set('Content-Type', 'multipart/form-data').send('invalid').expect(400)
  await post()
    .set('Content-Type', 'multipart/form-data; boundary=b')
    .send('--b\r\nContent-Disposition: form-data; name="title"\r\n\r\nabc')
    .expect(400)
  await post().field('title', 'name').expect(400)
  await post()
    .field('title', 'name')
    .field('title', 'duplicate')
    .attach('file', data, 'a.txt')
    .expect(400)
  await post().field('title', 'a').field('tagIds', '[').attach('file', data, 'a.txt').expect(400)
  await post()
    .field('title', 'a')
    .field('ownerId', actor.id)
    .attach('file', data, 'a.txt')
    .expect(400)
  await post()
    .field('title', 'a')
    .attach('file', data, 'a.txt')
    .attach('file', data, 'b.txt')
    .expect(400)
  await post()
    .field('title', 'a')
    .attach('file', data, { filename: 'a.txt', contentType: 'image/png' })
    .expect(415)
  await post()
    .field('title', 'a')
    .attach('file', Buffer.alloc(MAX_BYTES + 1), 'a.txt')
    .expect(413)
  expect(storage.put).not.toHaveBeenCalled()
})
it('bounds concurrent uploads before buffering and frees slots on failure', async () => {
  let release!: () => void
  const gate = new Promise<void>((done) => {
    release = done
  })
  const storage = {
    put: vi.fn(async () => {
      await gate
      throw Error('down')
    }),
    read: vi.fn(),
    remove: vi.fn(),
  }
  const app = createApp(readEnv({ NODE_ENV: 'test' }), {
    libraryRouter: createLibraryRouter({} as Database, async () => actor, storage),
  })
  const upload = () =>
    request(app)
      .post('/api/v1/documents')
      .set('Authorization', 'Bearer test')
      .field('title', 'test')
      .attach('file', Buffer.from('A'), 'a.txt')
  const active = Promise.all([upload(), upload()])
  try {
    await vi.waitFor(() => expect(storage.put).toHaveBeenCalledTimes(2))
    await upload().expect('Retry-After', '5').expect(429)
  } finally {
    release()
  }
  expect((await active).map((res) => res.status)).toEqual([503, 503])
  await upload().expect(503)
})
it('normalizes tags, rejects duplicate IDs and disallows untrusted keys', () => {
  expect(tagBody.parse({ name: '  ＴＳ \n  Web  ' }).name).toBe('TS Web')
  expect(
    metadata.safeParse({ title: 'a', tagIds: [actor.id, actor.id.toUpperCase()] }).success,
  ).toBe(false)
  expect(() => managedKey(actor.id, 'avatars/' + actor.id + '/' + randomUUID())).toThrow()
  expect(() => managedKey(actor.id, 'documents/' + randomUUID() + '/' + randomUUID())).toThrow()
  expect(documentQuery.parse({})).toMatchObject({ page: 1, limit: 20 })
  for (const input of [
    { page: 0 },
    { limit: '101' },
    { sort: 'ownerId' },
    { status: 'DELETING' },
    { ownerId: actor.id },
  ])
    expect(documentQuery.safeParse(input).success).toBe(false)
})
it('cleans rejected writes but never deletes after an uncertain commit', async () => {
  const storage = { put: vi.fn(async () => {}), remove: vi.fn(async () => {}), read: vi.fn() }
  for (const committed of [false, true]) {
    const tx = {
      session: { findFirst: async () => ({ user: { role: 'STUDENT' } }) },
      document: {
        create: async () => {
          if (!committed) throw Error('write failed')
          return { tags: [], status: 'UPLOADED', processingAttempts: 0, _count: { chunks: 0 } }
        },
      },
    }
    const db = {
      $transaction: async (fn: (input: unknown) => Promise<unknown>) => {
        await fn(tx)
        throw Error('commit uncertain')
      },
    } as unknown as Database
    await expect(
      createLibraryService(db, storage).upload(actor, {
        ...txt,
        title: 'Test',
        bytes: Buffer.from('ok'),
      }),
    ).rejects.toThrow()
  }
  expect(storage.put).toHaveBeenCalledTimes(2)
  expect(storage.remove).toHaveBeenCalledExactlyOnceWith(storage.put.mock.calls[0]?.at(0))
})
