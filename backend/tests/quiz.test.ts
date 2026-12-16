import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Database } from '../src/database/client.js'
import { aiConsumers } from '../src/modules/ai/index.js'
import { providerSchema } from '../src/modules/ai/structured-output.js'
import { batchKey } from '../src/modules/library/draft-source.js'
import {
  batchSchema,
  createQuiz,
  editQuiz,
  generateDraft,
  listQuizzes,
} from '../src/modules/quiz/quiz.schemas.js'
import { receiptId } from '../src/modules/quiz/quiz.service.js'
vi.mock('../src/modules/ai/gemini.provider.js', () => ({
  createGeminiProvider: () => ({ metadata: { dimension: 768 } }),
}))
const key = randomUUID()
const q = {
  prompt: '  React  là gì? ',
  options: ['a b', 'b', 'c', 'D😀'],
  correctIndex: 0,
  explanation: 'Giải thích',
  topicLabel: ' Ｒeact   19 ',
}
const body = {
  mode: 'manual',
  title: ' A ',
  requestKey: key,
  difficulty: 'BEGINNER',
  questions: [q],
}
it('keeps display whitespace and normalizes canonical labels', () => {
  expect(createQuiz.parse(body)).toMatchObject({
    title: 'A',
    questions: [{ ...q, prompt: 'React  là gì?', topicLabel: 'React 19' }],
  })
})
it.each([
  { correctIndex: '1' },
  { correctIndex: -1 },
  { correctIndex: 4 },
  { correctIndex: 1.5 },
  { correctIndex: [0, 1] },
  { correctIndex: undefined },
  { options: ['a', 'b', 'c'] },
  { options: [...q.options, 'e'] },
  { options: ['a b', '  Ａ   B ', 'c', 'd'] },
  { options: ['a', ' ', 'b', 'c'] },
  { options: ['a', 'b', 'c', 'x'.repeat(301)] },
  { explanation: ' ' },
  { explanation: '\ud800' },
  { prompt: '\0' },
  { topicId: key },
  { topicLabel: undefined },
  { topicLabel: '\u0000' },
  { topicLabel: 'İ'.repeat(150) },
  { sortOrder: 1 },
  { id: key },
  { ownerId: key },
])('rejects invalid question %#', (change) => {
  expect(createQuiz.safeParse({ ...body, questions: [{ ...q, ...change }] }).success).toBe(false)
})
it('bounds the full collection and rejects duplicate prompts, IDs and untrusted fields', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ({ ...q, prompt: String(i) }))
  expect(createQuiz.safeParse({ ...body, questions: twenty }).success).toBe(true)
  for (const change of [
    { questions: [] },
    { questions: [...twenty, q] },
    { questions: [q, { ...q, prompt: 'ＲＥＡＣＴ LÀ GÌ?' }] },
    { ownerId: key },
    { title: ' ' },
    { title: 'x'.repeat(151) },
    { difficulty: 'easy' },
    { requestKey: 'x' },
  ])
    expect(createQuiz.safeParse({ ...body, ...change }).success).toBe(false)
  expect(
    editQuiz.safeParse({
      title: 'A',
      difficulty: 'BEGINNER',
      expectedUpdatedAt: new Date().toISOString(),
      questions: twenty.map((t) => ({ ...t, id: key })),
    }).success,
  ).toBe(false)
  for (const change of [
    { limit: '101' },
    { page: '0' },
    { search: 'x'.repeat(151) },
    { ownerId: key },
  ])
    expect(listQuizzes.safeParse(change).success).toBe(false)
})
it('separates Quiz, Flashcards, owner and batch receipts', () => {
  const id = receiptId(key, key)
  expect(id[14]).toBe('8')
  expect(id).not.toBe(receiptId(randomUUID(), key))
  const keys = new Set(
    Array.from({ length: 10 }, (_, i) => z.uuidv4().parse(batchKey('quiz-generation/v1', key, i))),
  )
  expect(keys.size).toBe(10)
  expect(keys.has(batchKey('flashcards/v1', key, 0))).toBe(false)
})
it('exports a strict JSON schema and rejects unsupported input', () => {
  expect(providerSchema(batchSchema(2, new Set(['S1']), new Set()))).toMatchObject({
    additionalProperties: false,
    properties: { questions: { maxItems: 2, items: { additionalProperties: false } } },
  })
  const base = {
    confirmProviderTransfer: true,
    expectedUpdatedAt: new Date().toISOString(),
    documentId: key,
    requestKey: key,
    count: 1,
    difficulty: 'ADVANCED',
  }
  expect(generateDraft.safeParse(base).success).toBe(true)
  for (const change of [
    { count: 0 },
    { count: 21 },
    { count: '1' },
    { count: 2.5 },
    { confirmProviderTransfer: false },
    { expectedUpdatedAt: 'today' },
    { prompt: 'bad' },
    { model: 'x' },
  ])
    expect(generateDraft.safeParse({ ...base, ...change }).success).toBe(false)
})
it('shares a single configured instance for all 16 flag combinations and remains off in Test', () => {
  const db = {} as Database
  const flags = [
    'AI_DOCUMENT_INDEXING_ENABLED',
    'AI_TUTOR_ENABLED',
    'AI_FLASHCARD_GENERATION_ENABLED',
    'AI_QUIZ_GENERATION_ENABLED',
  ]
  for (let mask = 0; mask < 16; mask++) {
    const env = {
      AI_API_KEY: 'fixture',
      AI_GEMINI_FREE_TIER_CONFIRMED: '1',
      ...Object.fromEntries(flags.map((k, i) => [k, mask & (1 << i) ? '1' : '0'])),
    }
    const consumers = aiConsumers(db, env)
    expect(Object.keys(consumers)).toEqual(
      ['indexing', 'tutor', 'flashcards', 'quizzes'].filter((_, i) => mask & (1 << i)),
    )
    expect(new Set(Object.values(consumers)).size).toBe(mask ? 1 : 0)
    expect(aiConsumers(db, { ...env, NODE_ENV: 'test' })).toEqual({})
  }
  expect(aiConsumers(db, { AI_QUIZ_GENERATION_ENABLED: '1' })).toEqual({})
})
