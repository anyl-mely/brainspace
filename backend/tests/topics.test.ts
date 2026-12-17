import { describe, expect, it } from 'vitest'
import {
  classifyTopic,
  topicQuery,
  topicStatsSchema,
} from '../src/modules/analytics/topics.schemas.js'
import { topicCountsSql } from '../src/modules/analytics/topics.service.js'

describe('ANA-02 BR-09', () => {
  it.each([
    [0, 0, 'INSUFFICIENT_DATA'],
    [0, 2, 'INSUFFICIENT_DATA'],
    [2, 2, 'INSUFFICIENT_DATA'],
    [0, 4, 'INSUFFICIENT_DATA'],
    [0, 5, 'REINFORCE'],
    [2, 5, 'REINFORCE'],
    [3, 5, 'PRACTICE_MORE'],
    [4, 5, 'GOOD'],
    [5, 5, 'GOOD'],
    [59, 100, 'REINFORCE'],
    [60, 100, 'PRACTICE_MORE'],
    [79, 100, 'PRACTICE_MORE'],
    [80, 100, 'GOOD'],
    [59999, 100000, 'REINFORCE'],
    [79999, 100000, 'PRACTICE_MORE'],
    [5404319552844594, Number.MAX_SAFE_INTEGER, 'REINFORCE'],
  ] as const)('BE-02 uses exact sample counts %i / %i', (c, a, expected) => {
    expect(classifyTopic(c, a)).toBe(expected)
  })
  it('validates range, pagination, ratio, sample, classification and private fields', () => {
    expect(topicQuery.parse({})).toEqual({ page: 1, limit: 20 })
    expect(topicQuery.parse({ page: '100000', limit: '100', days: '30' })).toEqual({
      page: 100000,
      limit: 100,
      days: 30,
    })
    const item = {
      topicId: '11111111-1111-4111-8111-111111111111',
      label: 'Node',
      correctCount: 2,
      answeredCount: 2,
      accuracy: 100,
      classification: 'INSUFFICIENT_DATA',
    }
    const data = {
      asOf: new Date(0).toISOString(),
      days: null,
      from: null,
      items: [item],
      pagination: { page: 1, limit: 20, total: 1 },
    }
    expect(topicStatsSchema.parse(data)).toEqual(data)
    for (const patch of [
      { classification: 'GOOD' },
      { correctCount: 3 },
      { answeredCount: 0 },
      { accuracy: null },
      { accuracy: 99 },
      { correctCount: 1.5 },
      { answeredCount: 2 ** 54 },
      { userId: 'extra' },
    ])
      expect(topicStatsSchema.safeParse({ ...data, items: [{ ...item, ...patch }] }).success).toBe(
        false,
      )
    for (const patch of [
      { days: 7 },
      { from: data.asOf },
      { items: [] },
      { items: [item, item], pagination: { ...data.pagination, total: 2 } },
    ])
      expect(topicStatsSchema.safeParse({ ...data, ...patch }).success).toBe(false)
  })
  it('BE-10 parameterizes identity, date and page in SQL', () => {
    const sql = topicCountsSql('caller', new Date(1), new Date(0), 2, 10)
    expect(sql.text).not.toContain('caller')
    expect(sql.values).toContain('caller')
    expect(sql.text).not.toMatch(/JOIN (questions|quizzes)\b/i)
  })
})
