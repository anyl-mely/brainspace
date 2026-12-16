import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '../src/database/client.js'
import { aiConsumers } from '../src/modules/ai/index.js'
import { createGeminiProvider } from '../src/modules/ai/gemini.provider.js'
import { ask, conversations, history, rename } from '../src/modules/tutor/tutor.schemas.js'
import { answerSchema } from '../src/modules/tutor/answer.js'

vi.mock('../src/modules/ai/gemini.provider.js', () => ({
  createGeminiProvider: vi.fn(() => ({ metadata: { provider: 'fixture' } })),
}))

describe('Tutor #27', () => {
  const output = answerSchema(new Map([['S1', { content: 'React 19, trang 3.' }]]))
  const grounded = {
    status: 'answered',
    citations: [{ sourceId: 'S1', quote: 'React 19, trang 3.' }],
  }
  it.each([
    'Theo tài liệu (trang 999), useEffect đồng bộ component.',
    'Xem [S99] để biết thêm.',
    'See page 12.',
    'See pp. 18–19.',
    'Theo TRANG số 5',
    'Xem trang thứ 999.',
    'Nguồn: giáo trình React',
    'Source #9',
    'See [1] and [2].',
    'Xem S1.',
    'See [ S 7 ]',
    'Xem [Ｓ９９].',
    'Nguồn 2',
    'Page No. 11',
    'Xem tr. 9',
    'See p. 5.',
  ])('F-02 rejects a prose attribution with a valid quote %#', (answer) => {
    expect(output.safeParse({ ...grounded, answer }).success).toBe(false)
  })
  it.each([
    'React 19 sử dụng 2 bước.',
    'Đọc items[0] và items[1].',
    'const items = [1, 2, 3]; console.log(items[0])',
    'Trang web có 3 mục.',
    'Call setPage(2) in version 3.1.',
  ])('F-02 keeps ordinary technical text %#', (answer) => {
    expect(output.parse({ ...grounded, answer }).answer).toBe(answer)
  })
  it('keeps flags independent, fails closed in Test or without configuration, shares one service', () => {
    const db = {} as Database
    const config = { AI_GEMINI_FREE_TIER_CONFIRMED: '1', AI_API_KEY: 'fixture' }
    const chat = { ...config, AI_TUTOR_ENABLED: '1' }
    const both = { ...chat, AI_DOCUMENT_INDEXING_ENABLED: '1' }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(aiConsumers(db, config)).toEqual({})
      expect(aiConsumers(db, { ...both, NODE_ENV: 'test' })).toEqual({})
      expect(aiConsumers(db, { AI_TUTOR_ENABLED: '1' })).toEqual({})
      expect(createGeminiProvider).not.toHaveBeenCalled()
      expect(Object.keys(aiConsumers(db, chat))).toEqual(['tutor'])
      expect(Object.keys(aiConsumers(db, { ...both, AI_TUTOR_ENABLED: '0' }))).toEqual(['indexing'])
      const services = aiConsumers(db, both)
      expect(services.tutor).toBeDefined()
      expect(services.tutor).toBe(services.indexing)
      expect(createGeminiProvider).toHaveBeenCalledTimes(3)
    } finally {
      warn.mockRestore()
    }
  })
  it('uses strict request DTOs, bounded history and immutable links', () => {
    expect(conversations.parse({})).toEqual({ page: 1, limit: 20 })
    const before = randomUUID()
    expect(history.safeParse({ before, page: '2' }).success).toBe(false)
    expect(history.safeParse({ before, limit: '100' }).success).toBe(true)
    expect(rename.safeParse({ title: 'title', documentId: before }).success).toBe(false)
    const valid = { question: '  Q  ', requestKey: randomUUID(), confirmProviderTransfer: true }
    expect(ask.parse(valid).question).toBe('Q')
    for (const key of [
      'ownerId',
      'model',
      'prompt',
      'documentId',
      'history',
      'sources',
      'citations',
      'result',
    ]) {
      expect(ask.safeParse({ ...valid, [key]: 'ignored' }).success).toBe(false)
    }
  })
})
