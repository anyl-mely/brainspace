import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  createNote,
  patchNote,
  notesQuery,
  markdownBytes,
} from '../src/modules/notes/notes.schemas.js'
import { createNotesService } from '../src/modules/notes/notes.service.js'
import type { Database } from '../src/database/client.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'

const actor: AuthIdentity = { id: randomUUID(), role: 'STUDENT', sessionId: randomUUID() }
const id = randomUUID()
const valid = { title: '  Nghiên cứu  ', markdown: '  # Heading  \r\n <script>x</script>\n  ' }

describe('Notes validation', () => {
  it('trims title, counts Unicode characters and preserves source verbatim', () => {
    expect(createNote.parse(valid)).toEqual({ ...valid, title: 'Nghiên cứu' })
    expect(createNote.parse({ ...valid, title: '😀'.repeat(150), markdown: '' }).markdown).toBe('')
    expect(patchNote.parse({ documentId: null })).toEqual({ documentId: null })
    expect(patchNote.parse({ documentId: id.toUpperCase() })).toEqual({ documentId: id })
  })
  it.each([
    { title: ' ' },
    { title: 'a'.repeat(151) },
    { title: '\0' },
    { title: '\ud800' },
    { markdown: '\udfff' },
    { markdown: '\0' },
    { documentId: '' },
    { documentId: 'wrong' },
    { ownerId: id },
    { updatedAt: 'bad' },
    { markdown: null },
  ])('rejects invalid input %#', (input) => {
    expect(createNote.safeParse({ ...valid, ...input }).success).toBe(false)
    expect(patchNote.safeParse(input).success).toBe(false)
  })
  it('rejects missing source and empty patches, enforces UTF-8 byte length', () => {
    expect(createNote.safeParse({ title: 'x' }).success).toBe(false)
    expect(patchNote.safeParse({}).success).toBe(false)
    const markdown = '😀'.repeat(markdownBytes / 4)
    expect(patchNote.safeParse({ markdown }).success).toBe(true)
    expect(createNote.safeParse({ ...valid, markdown: markdown + 'a' }).success).toBe(false)
  })
  it('limits pagination and rejects unsupported filters', () => {
    expect(notesQuery.parse({})).toEqual({ page: 1, limit: 20 })
    expect(notesQuery.parse({ limit: '100', page: '2' })).toEqual({ limit: 100, page: 2 })
    for (const query of [
      { page: '0' },
      { page: '1.1' },
      { limit: '101' },
      { limit: ['1'] },
      { sort: 'id' },
      { search: 'x' },
      { ownerId: id },
    ])
      expect(notesQuery.safeParse(query).success).toBe(false)
  })
})
describe('Notes service boundaries', () => {
  it('scopes both list queries and detail, never disclosing a foreign source', async () => {
    const row = {
      id,
      title: 'A',
      markdown: 'B',
      createdAt: new Date(),
      updatedAt: new Date(),
      document: { id: randomUUID(), title: 'private', ownerId: randomUUID(), status: 'READY' },
    }
    const note = {
      findMany: vi.fn().mockResolvedValue([row]),
      count: vi.fn().mockResolvedValue(1),
      findFirst: vi.fn().mockResolvedValue(row),
    }
    const service = createNotesService({
      note,
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    } as unknown as Database)
    const page = await service.list(actor, { page: 2, limit: 5 })
    expect(note.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: actor.id }, skip: 5, take: 5 }),
    )
    expect(note.count).toHaveBeenCalledWith({ where: { ownerId: actor.id } })
    expect(page.items[0]).not.toHaveProperty('markdown')
    expect(await service.get(actor, id)).toEqual({ ...row, documentId: null, document: null })
    expect(note.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id, ownerId: actor.id } }),
    )
  })
  it.each([
    ['P2025', 404],
    ['P2003', 404],
    ['P2034', 409],
  ] as const)('maps %s without exposing DB details', async (code, status) => {
    const service = createNotesService({
      $transaction: async () => {
        throw { code, meta: 'private' }
      },
    } as unknown as Database)
    await expect(service.remove(actor, id)).rejects.toMatchObject({
      status,
      code: status === 404 ? 'NOT_FOUND' : 'CONFLICT',
    })
  })
})
