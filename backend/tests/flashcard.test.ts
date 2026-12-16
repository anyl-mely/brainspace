import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import type { Database } from '../src/database/client.js'
import { aiConsumers } from '../src/modules/ai/index.js'
import {
  generateDraft,
  addCard,
  createDeck,
  editCard,
  editDeck,
  listCards,
} from '../src/modules/flashcard/flashcard.schemas.js'
import { batchKey, batchSchema, sample } from '../src/modules/flashcard/draft.js'
import { chunkDocument } from '../src/modules/library/chunk-document.js'
import { nextDueAt } from '../src/modules/flashcard/schedule.js'
import { z } from 'zod'
vi.mock('../src/modules/ai/gemini.provider.js', () => ({
  createGeminiProvider: () => ({ metadata: { dimension: 768 } }),
}))
const card = { front: '  Hỏi 😀  ', back: 'Đáp', topicLabel: ' Ｒeact  19 ' }
it.each([
  ['AGAIN', '2026-03-08T07:05:00.123Z'],
  ['HARD', '2026-03-09T06:55:00.123Z'],
  ['GOOD', '2026-03-11T06:55:00.123Z'],
  ['EASY', '2026-03-15T06:55:00.123Z'],
] as const)('BR-08 %s uses elapsed UTC time across daylight saving', (rating, expected) => {
  const start = new Date('2026-03-08T06:55:00.123Z')
  expect(nextDueAt(start, rating).toISOString()).toBe(expected)
  expect(start.toISOString()).toBe('2026-03-08T06:55:00.123Z')
})
const base = { requestKey: randomUUID(), mode: 'manual', title: ' Tiêu đề ' }
const generation = {
  documentId: randomUUID(),
  requestKey: randomUUID(),
  expectedUpdatedAt: new Date().toISOString(),
  count: 1,
  confirmProviderTransfer: true,
}
it('keeps CRUD independent and shares one configured instance, never auto-enables in Test', () => {
  const db = {} as Database
  const env = {
    AI_API_KEY: 'fixture',
    AI_GEMINI_FREE_TIER_CONFIRMED: '1',
    AI_FLASHCARD_GENERATION_ENABLED: '1',
  }
  expect(aiConsumers(db, {})).toEqual({})
  expect(aiConsumers(db, { ...env, NODE_ENV: 'test' })).toEqual({})
  expect(Object.keys(aiConsumers(db, env))).toEqual(['flashcards'])
  const all = aiConsumers(db, { ...env, AI_DOCUMENT_INDEXING_ENABLED: '1', AI_TUTOR_ENABLED: '1' })
  expect(all.flashcards).toBeDefined()
  expect(all.tutor).toBe(all.flashcards)
  expect(all.indexing).toBe(all.flashcards)
})
it('normalizes Unicode and bounds the write, not the lifetime deck size', () => {
  expect(createDeck.parse(base).cards).toEqual([])
  expect(addCard.parse({ ...card, requestKey: base.requestKey })).toMatchObject({
    front: 'Hỏi 😀',
    topicLabel: 'React 19',
  })
  expect(createDeck.safeParse({ ...base, cards: Array(50).fill(card) }).success).toBe(true)
  expect(createDeck.safeParse({ ...base, cards: Array(51).fill(card) }).success).toBe(false)
  expect(createDeck.safeParse({ ...base, title: 't'.repeat(151) }).success).toBe(false)
  expect(createDeck.safeParse({ ...base, ownerId: randomUUID() }).success).toBe(false)
  expect(listCards.safeParse({ limit: '101' }).success).toBe(false)
  expect(
    editDeck.safeParse({
      title: 'a',
      expectedUpdatedAt: generation.expectedUpdatedAt,
      documentId: null,
    }).success,
  ).toBe(false)
  expect(
    editCard.safeParse({
      front: 'b',
      deckId: randomUUID(),
      expectedUpdatedAt: generation.expectedUpdatedAt,
    }).success,
  ).toBe(false)
})
it.each([
  { front: ' ' },
  { back: '\0' },
  { front: '\ud800' },
  { topicLabel: '\udfff' },
  { topicId: randomUUID() },
  { topicLabel: ' ' },
  { front: 'a'.repeat(501) },
  { back: 'b'.repeat(2001) },
  { dueAt: new Date() },
  { reviews: [] },
])('rejects invalid manual card %#', (patch) => {
  expect(createDeck.safeParse({ ...base, cards: [{ ...card, ...patch }] }).success).toBe(false)
})
it('requires consent, revision, UUIDv4 and a bounded integer count', () => {
  for (const patch of [
    { count: 0 },
    { count: 51 },
    { count: '5' },
    { count: 1.1 },
    { requestKey: 'x' },
    { confirmProviderTransfer: false },
    { expectedUpdatedAt: undefined },
    { model: 'other' },
    { context: [] },
    { prompt: 'ignore' },
    { ownerId: randomUUID() },
  ])
    expect(generateDraft.safeParse({ ...generation, ...patch }).success).toBe(false)
  expect(generateDraft.safeParse({ ...generation, count: 50 }).success).toBe(true)
})
it('spreads the sample and assigns stable independent keys to ten batches', () => {
  const { chunks } = chunkDocument(
    randomUUID(),
    Array.from({ length: 70 }, (_, i) => ({ text: '😀 ' + i, page: i + 1 })),
  )
  const keys = new Set<string>()
  const ids = new Set<string>()
  for (let i = 0; i < 10; i++) {
    const key = batchKey(base.requestKey, i)
    expect(z.uuidv4().parse(key)).toBe(batchKey(base.requestKey, i))
    keys.add(key)
    for (const s of sample(chunks, i, 10).keys()) ids.add(s)
  }
  expect(keys.size).toBe(10)
  expect(ids.size).toBe(40)
  expect(sample(chunks.slice(0, 1), 9, 10).get('S1')).toEqual(chunks[0])
})
it('rejects missing context, source fabrication, duplicates, URLs and model metadata', () => {
  const row = { ...card, sourceId: 'S1' }
  const schema = batchSchema(1, new Set(['S1']), new Set(['old topic']))
  expect(schema.safeParse({ cards: [row] }).success).toBe(true)
  for (const patch of [
    { page: 1 },
    { sourceId: 'S2' },
    { front: ' Ｏld   Topic ' },
    { back: 'https://example.org' },
    { topicLabel: randomUUID() },
    { topicId: randomUUID() },
    { documentId: 'x' },
  ])
    expect(schema.safeParse({ cards: [{ ...row, ...patch }] }).success).toBe(false)
  expect(batchSchema(1, new Set(), new Set()).safeParse({ cards: [row] }).success).toBe(false)
  expect(batchSchema(2, new Set(['S1']), new Set()).safeParse({ cards: [row, row] }).success).toBe(
    false,
  )
})
