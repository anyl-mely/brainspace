import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../src/database/client.js'
import { indexingAi } from '../src/modules/ai/index.js'
import { documentInput, queryInput, vectorLiteral } from '../src/modules/library/embedding.js'

describe('gemini2-qa-v1 inputs and pgvector storage', () => {
  it('preserves Spike formatting and rejects invalid questions', () => {
    expect(documentInput('  Chủ đề ', 'Tiếng Việt 😀')).toBe('title: Chủ đề | text: Tiếng Việt 😀')
    expect(documentInput(' ', 'x')).toBe('title: none | text: x')
    expect(queryInput('  Học gì?  ')).toBe('task: question answering | query: Học gì?')
    for (const q of ['', ' ', 'a'.repeat(1001), '\u0000', '\ud800'])
      expect(() => queryInput(q)).toThrow()
  })
  it('R-01 counts the prefix and UTF-8 content at the formatter boundary', () => {
    // #24 emits at most 420 code points. Exercise the formatter independently of storage.
    const prefix = 'title: none | text: '
    const content = '😀'.repeat(1019)
    expect(documentInput('', content)).toBe(prefix + content)
    expect(Buffer.byteLength(prefix + content)).toBe(4096)
    expect(Buffer.byteLength(prefix + content + 'a')).toBe(4097)
    expect(() => documentInput('', content + 'a')).toThrow(
      expect.objectContaining({ reason: 'INVALID_INPUT', status: 400, code: 'VALIDATION_ERROR' }),
    )
  })
  it('rejects zero, wrong size, invalid and float32-degenerate vectors', () => {
    for (const n of [0, NaN, Infinity, Number.MIN_VALUE, 1e-30, 1e30, Number.MAX_VALUE]) {
      expect(() => vectorLiteral(Array(768).fill(n))).toThrow()
    }
    expect(() => vectorLiteral([1])).toThrow()
    expect(JSON.parse(vectorLiteral(Array(768).fill(0.1)))).toEqual(
      Array(768).fill(Math.fround(0.1)),
    )
  })
  it('requires explicit enablement and provider configuration, disabling real AI in test', () => {
    const db = {} as Database
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(indexingAi(db, {})).toBeUndefined()
      expect(indexingAi(db, { AI_GEMINI_FREE_TIER_CONFIRMED: '1' })).toBeUndefined()
      expect(indexingAi(db, { AI_DOCUMENT_INDEXING_ENABLED: '1' })).toBeUndefined()
      expect(
        indexingAi(db, { NODE_ENV: 'test', AI_DOCUMENT_INDEXING_ENABLED: '1' }),
      ).toBeUndefined()
      expect(warn).toHaveBeenCalledExactlyOnceWith('document_indexing_unavailable')
    } finally {
      warn.mockRestore()
    }
  })
})
