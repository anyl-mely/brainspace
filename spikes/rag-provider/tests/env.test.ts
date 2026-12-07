import { describe, expect, it } from 'vitest'

import { readConfig } from '../src/config/env.js'

const validEnv = {
  AI_PROVIDER: 'gemini',
  AI_API_KEY: 'test-key-not-real',
  AI_MODEL: 'gemini-3.5-flash-lite',
  EMBEDDING_MODEL: 'gemini-embedding-2',
  EMBEDDING_DIMENSION: '768',
  AI_TIMEOUT_MS: '30000',
}

describe('Environment configuration', () => {
  it('loads valid configuration', () => {
    const config = readConfig(validEnv)

    expect(config.provider).toBe('gemini')
    expect(config.embeddingDimension).toBe(768)
    expect(config.timeoutMs).toBe(30000)
  })

  it.each([
    ['AI_API_KEY', ''],
    ['AI_API_KEY', 'YOUR_GEMINI_API_KEY'],
    ['AI_PROVIDER', 'openai'],
    ['AI_MODEL', 'invalid-model'],
    ['EMBEDDING_MODEL', 'invalid-model'],
    ['EMBEDDING_DIMENSION', '1536'],
    ['AI_TIMEOUT_MS', '0'],
    ['AI_TIMEOUT_MS', '120000'],
  ])('rejects invalid %s configuration', (field, value) => {
    expect(() =>
      readConfig({
        ...validEnv,
        [field]: value,
      }),
    ).toThrow(field)
  })

  it('does not expose the API key in validation errors', () => {
    const secret = 'test-secret-must-not-appear'

    expect(() =>
      readConfig({
        ...validEnv,
        AI_API_KEY: secret,
        EMBEDDING_DIMENSION: 'invalid',
      }),
    ).toThrow('EMBEDDING_DIMENSION')

    try {
      readConfig({
        ...validEnv,
        AI_API_KEY: secret,
        EMBEDDING_DIMENSION: 'invalid',
      })
    } catch (error) {
      expect((error as Error).message).not.toContain(secret)
    }
  })
})
