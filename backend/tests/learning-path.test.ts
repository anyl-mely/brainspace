import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import {
  pathSchema,
  pathPatchSchema,
  itemSchema,
  itemPatchSchema,
  topicSchema,
  orderSchema,
  pathQuerySchema,
} from '../src/modules/learning-path/learning-path.schemas.js'
import { progressOf } from '../src/modules/learning-path/learning-path.service.js'

const path = { title: 'A', goal: 'Review', level: 'BEGINNER', targetDays: 1, minutesPerDay: 15 }
const item = { title: 'A', topicId: randomUUID() }
describe('Learning path input and progress', () => {
  it('accepts both boundaries and trims titles', () => {
    expect(pathSchema.parse(path)).toEqual(path)
    const title = 'a'.repeat(150)
    expect(
      pathSchema.parse({ ...path, title: ' ' + title + ' ', targetDays: 365, minutesPerDay: 480 })
        .title,
    ).toBe(title)
    expect(itemSchema.parse({ ...item, title, estimatedMinutes: 0 }).title).toBe(title)
  })
  it.each([
    { title: '  ' },
    { title: 'a'.repeat(151) },
    { goal: ' ' },
    { goal: 'a\u0000b' },
    { level: 'EASY' },
    { targetDays: 0 },
    { targetDays: 366 },
    { targetDays: 1.1 },
    { minutesPerDay: 14 },
    { minutesPerDay: 481 },
    { minutesPerDay: '15' },
    { ownerId: randomUUID() },
    { status: 'COMPLETED' },
  ])('rejects path %o on create and patch', (patch) => {
    expect(pathSchema.safeParse({ ...path, ...patch }).success).toBe(false)
    expect(pathPatchSchema.safeParse(patch).success).toBe(false)
  })
  it('restricts item writes and canonicalizes UUIDs and labels', () => {
    expect(pathPatchSchema.safeParse({}).success).toBe(false)
    expect(itemPatchSchema.safeParse({}).success).toBe(false)
    expect(itemSchema.safeParse({ title: 'A' }).success).toBe(false)
    for (const patch of [
      { title: ' ' },
      { title: 'a'.repeat(151) },
      { estimatedMinutes: -1 },
      { estimatedMinutes: 1.2 },
      { estimatedMinutes: 2147483648 },
      { status: 'DONE' },
      { topicLabel: ' ' },
      { topicId: 'bad' },
      { sortOrder: 0 },
      { ownerId: randomUUID() },
    ]) {
      expect(itemSchema.safeParse({ ...item, ...patch }).success).toBe(false)
      expect(itemPatchSchema.safeParse(patch).success).toBe(false)
    }
    expect(itemSchema.safeParse({ ...item, topicLabel: 'abc' }).success).toBe(false)
    expect(
      orderSchema.safeParse({ orderedIds: [item.topicId, item.topicId.toUpperCase()] }).success,
    ).toBe(false)
    expect(topicSchema.parse({ label: '  Ｒeact \t Core  ' })).toEqual({ label: 'React Core' })
  })
  it('validates list options', () => {
    expect(pathQuerySchema.parse({})).toEqual({ page: 1, limit: 20 })
    expect(pathQuerySchema.parse({ limit: '100' }).limit).toBe(100)
    for (const q of [
      { page: '0' },
      { limit: '101' },
      { limit: '2e1' },
      { page: ['1', '2'] },
      { status: 'BAD' },
      { sort: 'createdAt:asc' },
      { ownerId: randomUUID() },
    ]) {
      expect(pathQuerySchema.safeParse(q).success).toBe(false)
    }
  })
  it('distinguishes a started task from an empty or untouched path', () => {
    expect(progressOf([])).toEqual({ total: 0, completed: 0, progress: 0, status: 'NOT_STARTED' })
    expect(progressOf([{ status: 'IN_PROGRESS' }])).toMatchObject({
      status: 'IN_PROGRESS',
      progress: 0,
    })
    expect(progressOf([{ status: 'COMPLETED' }, { status: 'NOT_STARTED' }])).toMatchObject({
      status: 'IN_PROGRESS',
      progress: 50,
    })
    expect(progressOf([{ status: 'COMPLETED' }])).toMatchObject({
      status: 'COMPLETED',
      progress: 100,
    })
  })
})
