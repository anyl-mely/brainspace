import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import type { Database } from '../src/database/client.js'
import { aiConsumers } from '../src/modules/ai/index.js'
import { providerSchema } from '../src/modules/ai/structured-output.js'
import { pathReceipt } from '../src/modules/learning-path/learning-path.service.js'
import {
  confirmPath,
  generatePath,
  itemSchema,
  modelDraft,
  pathSchema,
} from '../src/modules/learning-path/learning-path.schemas.js'

const requestKey = '10000000-0000-4000-8000-000000000002'
const settings = { goal: 'ReactJS', level: 'BEGINNER', targetDays: 30, minutesPerDay: 120 }
const generate = { ...settings, requestKey, confirmProviderTransfer: true }
const task = {
  title: 'JSX',
  topicLabel: 'Ｒｅａｃｔ   JS',
  description: 'Render',
  estimatedMinutes: 10,
}
const plan = { title: 'React', items: [task] }
const save = { ...settings, ...plan, mode: 'ai', requestKey }

it('PATH-02 BR-02 validates generation limits and leaves manual ranges unchanged', () => {
  for (const [targetDays, minutesPerDay] of [
    [1, 15],
    [365, 480],
  ])
    expect(generatePath.safeParse({ ...generate, targetDays, minutesPerDay }).success).toBe(true)
  for (const patch of [
    { targetDays: 0 },
    { targetDays: 366 },
    { targetDays: 1.25 },
    { minutesPerDay: 14 },
    { minutesPerDay: 481 },
    { minutesPerDay: '120' },
    { level: 'X' },
    { goal: ' ' },
    { goal: 'a\0b' },
    { goal: 'a'.repeat(1001) },
    { goal: 'ệ'.repeat(934) },
    { requestKey: 'not-a-key' },
    { confirmProviderTransfer: false },
    { confirmProviderTransfer: undefined },
    { model: 'g' },
    { ownerId: randomUUID() },
    { role: 'ADMIN' },
  ])
    expect(generatePath.safeParse({ ...generate, ...patch }).success).toBe(false)
  expect(
    generatePath.parse({ ...generate, goal: '  ' + 'ệ'.repeat(933) + 'x ' }).goal,
  ).toHaveLength(934)
  expect(pathSchema.parse({ ...settings, title: 'a', goal: 'x'.repeat(10000) }).goal).toHaveLength(
    10000,
  )
  expect(itemSchema.parse({ ...task, estimatedMinutes: 0 }).estimatedMinutes).toBe(0)
})
it('PATH-02 model schema exports nested strict objects, rejects malformed content and normalizes topics', () => {
  const schema = modelDraft(120)
  expect(providerSchema(schema)).toMatchObject({
    additionalProperties: false,
    properties: { items: { minItems: 1, maxItems: 8, items: { additionalProperties: false } } },
  })
  expect(schema.parse(plan).items[0]?.topicLabel).toBe('React JS')
  for (const patch of [
    { title: ' ' },
    { title: 'a'.repeat(101) },
    { title: '<b>x</b>' },
    { title: undefined },
    { topicLabel: randomUUID() },
    { topicLabel: '　' },
    { topicLabel: 'x'.repeat(81) },
    { description: 'x'.repeat(161) },
    { description: 'http://bad' },
    { description: '\ud800' },
    { status: 'COMPLETED' },
    { sortOrder: 0 },
    { topicId: randomUUID() },
    { id: randomUUID() },
    { ownerId: randomUUID() },
    ...[0, -1, 0.5, 121, NaN, Infinity, '1'].map((estimatedMinutes) => ({ estimatedMinutes })),
  ])
    expect(schema.safeParse({ ...plan, items: [{ ...task, ...patch }] }).success).toBe(false)
  for (const patch of [
    { items: [] },
    { items: Array(9).fill(task) },
    { goal: 'override' },
    { items: [task, { ...task, estimatedMinutes: 111 }] },
  ])
    expect(schema.safeParse({ ...plan, ...patch }).success).toBe(false)
})
it('PATH-02 confirms only strict, nonempty, ordered edits inside the budget', () => {
  expect(confirmPath.parse({ ...save, items: Array(50).fill(task) }).items).toHaveLength(50)
  for (const patch of [
    { items: [] },
    { items: Array(51).fill(task) },
    { mode: 'manual' },
    { requestKey: undefined },
    { ownerId: randomUUID() },
    { progress: 1 },
    { items: [task, { ...task, estimatedMinutes: 3591 }] },
  ])
    expect(confirmPath.safeParse({ ...save, ...patch }).success).toBe(false)
  for (const patch of [
    { topicLabel: undefined },
    { topicId: randomUUID() },
    { description: 'a'.repeat(1001) },
    { status: 'COMPLETED' },
    { sortOrder: 1 },
    { estimatedMinutes: 0 },
    { estimatedMinutes: 1.5 },
    { title: ' ' },
    { topicLabel: 'x'.repeat(151) },
  ])
    expect(confirmPath.safeParse({ ...save, items: [{ ...task, ...patch }] }).success).toBe(false)
  expect(pathSchema.safeParse(save).success).toBe(false)
})
it('PATH-02 UUIDv8 matches the browser vector and isolates owners', () => {
  const id = pathReceipt('10000000-0000-4000-8000-000000000001', requestKey)
  expect(id).toBe('b7a566fe-4252-87af-960b-25bba2622d1d')
  expect(pathReceipt(randomUUID(), requestKey)).not.toBe(id)
})
it('PATH-02 defaults off, isolates Test and does not activate other consumers', () => {
  const db = {} as Database
  const enabled = {
    AI_LEARNING_PATH_GENERATION_ENABLED: '1',
    AI_GEMINI_FREE_TIER_CONFIRMED: '1',
    AI_API_KEY: 'fixture',
  }
  expect(aiConsumers(db, {})).toEqual({})
  expect(aiConsumers(db, { AI_LEARNING_PATH_GENERATION_ENABLED: '1' })).toEqual({})
  expect(aiConsumers(db, { ...enabled, NODE_ENV: 'test' })).toEqual({})
  expect(Object.keys(aiConsumers(db, enabled))).toEqual(['learningPaths'])
})
