import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { readAiConfig } from '../src/modules/ai/ai-config.js'
import { AiError } from '../src/modules/ai/ai-error.js'
import type { AiProvider } from '../src/modules/ai/ai-provider.js'
import { createAiService } from '../src/modules/ai/ai.service.js'
import type { AiUsage } from '../src/modules/ai/ai-usage.service.js'
import { createGeminiProvider } from '../src/modules/ai/gemini.provider.js'
import type { AuthIdentity } from '../src/modules/auth/auth.middleware.js'

const identity: AuthIdentity = { id: randomUUID(), sessionId: randomUUID(), role: 'STUDENT' }
const request = { prompt: 'private-prompt', requestKey: randomUUID(), context: ['private-context'] }
const schema = z.strictObject({
  items: z
    .array(z.strictObject({ name: z.string().min(1).max(5) }))
    .min(1)
    .max(2),
})
const env = { AI_API_KEY: 'fixture-only', AI_GEMINI_FREE_TIER_CONFIRMED: '1' }
const config = readAiConfig(env)

function fixture() {
  const usage = {
    reserve: vi.fn<AiUsage['reserve']>().mockResolvedValue('usage-id'),
    dispatch: vi.fn<AiUsage['dispatch']>().mockResolvedValue(undefined),
    cancel: vi.fn<AiUsage['cancel']>().mockResolvedValue(undefined),
    finish: vi.fn<AiUsage['finish']>().mockResolvedValue(undefined),
  }
  const provider = {
    metadata: {
      provider: 'test',
      generationModel: 'g',
      embeddingModel: 'e',
      dimension: 2,
      formatVersion: 'v1',
    },
    generate: vi
      .fn<
        (
          input: Parameters<AiProvider['generate']>[0],
          signal: AbortSignal,
        ) => ReturnType<AiProvider['generate']>
      >()
      .mockResolvedValue({ value: 'ok' }),
    embed: vi
      .fn<(inputs: string[], signal: AbortSignal) => ReturnType<AiProvider['embed']>>()
      .mockResolvedValue({ value: [[0.25, -0.25]] }),
  }
  const adapter: AiProvider = {
    metadata: provider.metadata,
    generate: (input, signal, dispatch) => dispatch(() => provider.generate(input, signal)),
    embed: (inputs, signal, dispatch) => dispatch(() => provider.embed(inputs, signal)),
  }
  return { usage, provider, adapter, ai: createAiService(adapter, usage, 30_000) }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('AI configuration', () => {
  it('defaults to the approved model pair and bounded policy', () => {
    expect(config).toMatchObject({
      provider: 'gemini',
      generationModel: 'gemini-3.5-flash-lite',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      timeoutMs: 30_000,
      dailyLimit: 20,
      concurrency: 2,
    })
    expect(
      readAiConfig({
        ...env,
        AI_TIMEOUT_MS: '30000',
        AI_DAILY_REQUEST_LIMIT: '20',
        AI_MAX_CONCURRENT_REQUESTS: '2',
      }),
    ).toMatchObject({ timeoutMs: 30000, dailyLimit: 20, concurrency: 2 })
  })

  it.each([
    { AI_API_KEY: ' ' },
    { AI_API_KEY: 'YOUR_GEMINI_API_KEY' },
    { AI_GEMINI_FREE_TIER_CONFIRMED: '0' },
    { AI_PROVIDER: 'other' },
    { AI_MODEL: 'other' },
    { EMBEDDING_MODEL: 'other' },
    { EMBEDDING_DIMENSION: '12' },
    { AI_TIMEOUT_MS: '0' },
    { AI_TIMEOUT_MS: '60001' },
    { AI_TIMEOUT_MS: '5000' },
    { AI_MAX_CONCURRENT_REQUESTS: '1' },
    { AI_DAILY_REQUEST_LIMIT: '10' },
    { AI_MAX_CONCURRENT_REQUESTS: '0' },
    { AI_DAILY_REQUEST_LIMIT: '21' },
    { AI_DAILY_REQUEST_LIMIT: '2.5' },
  ])('rejects unsafe configuration %j without exposing secrets', (override) => {
    expect(() => readAiConfig({ ...env, ...override })).toThrow(
      new AiError('AI_CONFIGURATION_ERROR'),
    )
  })
})

describe('shared AI service with injected provider', () => {
  it('does not charge local adapter failures and rejects a result without dispatch', async () => {
    const { adapter, usage, ai } = fixture()
    adapter.generate = async () => {
      throw new AiError('AI_CONFIGURATION_ERROR')
    }
    await expect(ai.generateText(identity, request)).rejects.toMatchObject({
      reason: 'AI_CONFIGURATION_ERROR',
    })
    adapter.generate = async () => ({ value: 'never sent' })
    await expect(ai.generateText(identity, request)).rejects.toMatchObject({
      reason: 'INVALID_PROVIDER_RESPONSE',
    })
    expect(usage.dispatch).not.toHaveBeenCalled()
    expect(usage.cancel).toHaveBeenCalledTimes(2)
    expect(usage.finish).not.toHaveBeenCalled()
  })

  it('expires stalled preparation and prevents a late transport call', async () => {
    vi.useFakeTimers()
    const { adapter, usage, ai } = fixture()
    const send = vi.fn(async () => ({ value: 'late' }))
    adapter.generate = async (_input, _signal, dispatch) => {
      await new Promise((resolve) => setTimeout(resolve, 121_000))
      return dispatch(send)
    }
    const refused = expect(ai.generateText(identity, request)).rejects.toMatchObject({
      reason: 'RESERVATION_EXPIRED',
    })
    await vi.advanceTimersByTimeAsync(120_000)
    await refused
    await vi.runAllTimersAsync()
    expect(usage.dispatch).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    expect(usage.cancel).toHaveBeenCalledExactlyOnceWith('usage-id')
  })

  it('starts the provider timeout only after dispatch and prevents a second handoff', async () => {
    vi.useFakeTimers()
    const { adapter, usage, ai } = fixture()
    const send = vi.fn(async () => ({ value: 'ok' }))
    adapter.generate = async (_input, _signal, dispatch) => {
      await new Promise((resolve) => setTimeout(resolve, 35_000))
      const result = await dispatch(send)
      await expect(dispatch(send)).rejects.toMatchObject({ reason: 'DUPLICATE_REQUEST' })
      return result
    }
    const result = ai.generateText(identity, request)
    await vi.advanceTimersByTimeAsync(35_000)
    await expect(result).resolves.toMatchObject({ value: 'ok' })
    expect(usage.dispatch).toHaveBeenCalledExactlyOnceWith(identity, 'usage-id')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('only passes generation data to the provider and returns typed, validated output', async () => {
    const { ai, usage, provider } = fixture()
    provider.generate.mockResolvedValue({
      value: '{"items":[{"name":"ok"}]}',
      tokenCount: 15,
      modelVersion: 'g-1',
    })
    const result = await ai.generateStructured(identity, request, schema)
    expect(result.value.items[0]?.name).toBe('ok')
    expect(result).toMatchObject({ tokenCount: 15, modelVersion: 'g-1' })
    expect(usage.reserve).toHaveBeenCalledWith(identity, 'GENERATE_STRUCTURED', request.requestKey)
    expect(provider.generate).toHaveBeenCalledWith(
      {
        prompt: request.prompt,
        context: request.context,
        maxOutputTokens: 1024,
        jsonSchema: expect.objectContaining({
          type: 'object',
          additionalProperties: false,
          required: ['items'],
        }),
      },
      expect.any(AbortSignal),
    )
    expect(usage.finish).toHaveBeenCalledWith('usage-id', 'SUCCESS', 15)
  })

  it.each([
    '{"items":',
    'null',
    '{}',
    '{"items":[]}',
    '{"items":[{"name":"longgg"}]}',
    '{"items":[{"name":2}]}',
    '{"items":[{"name":"ok","extra":true}]}',
    '{"items":[{"name":"ok"}],"extra":true}',
  ])('rejects malformed or mismatched JSON %s', async (value) => {
    const { ai, provider, usage } = fixture()
    provider.generate.mockResolvedValue({ value, tokenCount: 7 })
    await expect(ai.generateStructured(identity, request, schema)).rejects.toMatchObject({
      reason: 'INVALID_STRUCTURED_OUTPUT',
      status: 502,
      code: 'AI_INVALID_RESPONSE',
    })
    expect(provider.generate).toHaveBeenCalledTimes(1)
    expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', 7)
  })

  it('rejects non-strict domain schemas before reservation, including nested objects', async () => {
    const { ai, usage } = fixture()
    for (const invalid of [
      z.object({ ok: z.boolean() }),
      z.strictObject({ x: z.array(z.object({})) }),
    ]) {
      await expect(ai.generateStructured(identity, request, invalid)).rejects.toMatchObject({
        reason: 'AI_CONFIGURATION_ERROR',
      })
    }
    expect(usage.reserve).not.toHaveBeenCalled()
  })

  it('enforces byte, context, token, batch and key caps before any provider usage', async () => {
    const { ai, usage, provider } = fixture()
    for (const invalid of [
      { userId: randomUUID() },
      { prompt: '  ' },
      { prompt: 'ệ'.repeat(3000) },
      { context: ['a'.repeat(18000), 'b'.repeat(8000)] },
      { context: Array(9).fill('x') },
      { requestKey: 'personal-data' },
      { maxOutputTokens: 1025 },
      { maxOutputTokens: 0 },
    ])
      await expect(ai.generateText(identity, { ...request, ...invalid })).rejects.toMatchObject({
        status: 400,
      })
    for (const inputs of [[], [''], ['a'.repeat(4097)], ['a', 'b', 'c', 'd', 'e']]) {
      await expect(
        ai.embed(identity, { requestKey: request.requestKey, inputs }),
      ).rejects.toMatchObject({ status: 400 })
    }
    expect(usage.reserve).not.toHaveBeenCalled()
    expect(provider.generate).not.toHaveBeenCalled()
    expect(provider.embed).not.toHaveBeenCalled()
  })

  it.each([
    { value: '  ' },
    { value: 'a'.repeat(16_385) },
    { value: 'ok', tokenCount: -1 },
    { value: 'ok', tokenCount: 2 ** 31 },
    { value: 'ok', outputTokens: 25 },
    { value: undefined, tokenCount: 33 },
  ])('rejects invalid text or metadata %#', async (response) => {
    const { ai, provider, usage } = fixture()
    provider.generate.mockResolvedValue(response)
    await expect(
      ai.generateText(identity, { ...request, maxOutputTokens: 24 }),
    ).rejects.toMatchObject({ reason: 'INVALID_PROVIDER_RESPONSE' })
    expect(usage.finish).toHaveBeenCalledWith(
      'usage-id',
      'FAILED',
      response.tokenCount === 33 ? 33 : null,
    )
  })

  it('checks batch cardinality, dimension, finite components and nonzero norms', async () => {
    const { ai, provider } = fixture()
    const input = { requestKey: request.requestKey, inputs: ['a'] }
    await expect(ai.embed(identity, input)).resolves.toEqual({
      value: [[0.25, -0.25]],
      tokenCount: null,
      modelVersion: null,
    })
    for (const value of [
      [],
      [[1]],
      [
        [1, 2],
        [3, 4],
      ],
      [[0, 0]],
      [[NaN, 1]],
      [[1, Infinity]],
    ]) {
      provider.embed.mockResolvedValue({ value })
      await expect(ai.embed(identity, input)).rejects.toMatchObject({
        reason: 'INVALID_PROVIDER_RESPONSE',
      })
    }
  })

  it('aborts and ignores late success, with no retry or extra reservation', async () => {
    vi.useFakeTimers()
    const { ai, provider, usage } = fixture()
    provider.generate.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ value: 'late' }), 31_000)
        }),
    )
    const check = expect(ai.generateText(identity, request)).rejects.toMatchObject({
      reason: 'PROVIDER_TIMEOUT',
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
    })
    await vi.advanceTimersByTimeAsync(30_000)
    await check
    expect(provider.generate.mock.calls[0]?.[1].aborted).toBe(true)
    await vi.runAllTimersAsync()
    expect(usage.reserve).toHaveBeenCalledTimes(1)
    expect(provider.generate).toHaveBeenCalledTimes(1)
    expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', null)
  })

  it('fails closed on reservation refusal and uncertain finalization', async () => {
    const { ai, provider, usage } = fixture()
    usage.reserve.mockRejectedValueOnce(new AiError('QUOTA_EXCEEDED'))
    await expect(ai.generateText(identity, request)).rejects.toMatchObject({
      status: 429,
      code: 'AI_QUOTA_EXCEEDED',
    })
    expect(provider.generate).not.toHaveBeenCalled()
    usage.finish.mockRejectedValueOnce(new AiError('USAGE_UNAVAILABLE'))
    await expect(ai.generateText(identity, request)).rejects.toMatchObject({ status: 503 })
    expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'SUCCESS', null)
  })
})

// Execute the pinned SDK with a mocked HTTP transport, never using environment credentials.
function gemini(body: unknown, status = 200) {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json(body, { status }))
  vi.stubGlobal('fetch', fetch)
  const { usage } = fixture()
  const ai = createAiService(createGeminiProvider(config), usage, config.timeoutMs)
  return { ai, usage, fetch }
}

describe('Gemini Developer API adapter', () => {
  it('withholds HTTP when the dispatch transaction denies the final slot', async () => {
    const { ai, fetch, usage } = gemini({})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    usage.dispatch.mockRejectedValue(new AiError('QUOTA_EXCEEDED'))
    await expect(ai.generateText(identity, request)).rejects.toMatchObject({
      reason: 'QUOTA_EXCEEDED',
      status: 429,
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    expect(usage.cancel).toHaveBeenCalledExactlyOnceWith('usage-id')
    expect(usage.finish).not.toHaveBeenCalled()
  })
  it.each([
    [400, 'INVALID_ARGUMENT', 'Response schema has too many states', 'SCHEMA_COMPLEXITY'],
    [400, 'INVALID_ARGUMENT', 'Unknown schema field: maxLength', 'SCHEMA_OR_FORMAT'],
    [503, 'UNAVAILABLE', 'The model is experiencing high demand', 'CAPACITY'],
    [503, 'UNAVAILABLE', 'service unavailable', 'HTTP_ERROR'],
    [429, 'RESOURCE_EXHAUSTED', 'quota exceeded', 'HTTP_ERROR'],
    [400, 'untrusted-secret', 'untrusted-message', 'HTTP_ERROR'],
  ] as const)(
    'reports only allowlisted fields for %i %s %#',
    async (status, rpc, message, hint) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const privateData = [
        env.AI_API_KEY,
        request.prompt,
        request.context[0],
        request.requestKey,
        identity.id,
      ].join(' ')
      const { ai, fetch, usage } = gemini(
        {
          error: {
            code: status,
            status: rpc,
            message: message + ' ' + privateData,
            details: [{ field: privateData }],
          },
          headers: { authorization: privateData },
        },
        status,
      )
      const result = await ai
        .generateStructured(identity, request, schema)
        .catch((error: unknown) => error)
      expect(result).toMatchObject({ status: status === 429 ? 429 : 503 })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', null)
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String))
      expect(JSON.parse(warn.mock.calls[0]![0])).toEqual({
        event: 'gemini_upstream_failure',
        operation: 'GENERATE_STRUCTURED',
        httpStatus: status,
        rpcStatus: rpc === 'untrusted-secret' ? 'UNKNOWN' : rpc,
        hint,
        ...(message.includes('maxLength') && { keyword: 'maxLength' }),
      })
      expect(JSON.stringify(result)).not.toContain('gemini_upstream_failure')
    },
  )

  it('distinguishes a network failure without logging the exception, URL or arbitrary cause', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { ai, fetch } = gemini({})
    fetch.mockRejectedValue(
      new TypeError(request.prompt, { cause: { code: 'ECONNRESET', url: env.AI_API_KEY } }),
    )
    await expect(
      ai.embed(identity, { requestKey: request.requestKey, inputs: ['input'] }),
    ).rejects.toMatchObject({ status: 503 })
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String))
    expect(JSON.parse(warn.mock.calls[0]![0])).toEqual({
      event: 'gemini_upstream_failure',
      operation: 'EMBED',
      httpStatus: null,
      hint: 'ECONNRESET',
    })
  })

  it('enforces string bounds locally even if Gemini returns a longer value', async () => {
    const { ai, fetch, usage } = gemini({
      candidates: [
        {
          finishReason: 'STOP',
          content: { parts: [{ text: '{"items":[{"name":"too long"}]}' }] },
        },
      ],
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(ai.generateStructured(identity, request, schema)).rejects.toMatchObject({
      status: 502,
    })
    const wire = JSON.parse(String(fetch.mock.calls[0]![1]?.body)).generationConfig
      .responseJsonSchema
    const array = wire.properties.items
    expect(array).toMatchObject({ type: 'array', minItems: 1, maxItems: 2 })
    expect(array.items.properties.name).toMatchObject({
      type: 'string',
      minLength: 1,
      maxLength: 5,
    })
    expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', null)
    expect(JSON.parse(warn.mock.calls[0]![0])).toMatchObject({ stage: 'ZOD', code: 'too_big' })
  })

  it.each([
    [
      { candidates: [{ finishReason: 'secret-finish' }] },
      { stage: 'CANDIDATE', finish: 'OTHER_OR_MISSING' },
    ],
    [{ modelVersion: 'private/version' }, { stage: 'MODEL_VERSION' }],
    [{ usageMetadata: { totalTokenCount: -1 } }, { stage: 'TOKEN_COUNT' }],
    [
      { usageMetadata: { totalTokenCount: 1, candidatesTokenCount: 2 } },
      { stage: 'OUTPUT_TOKENS' },
    ],
    [
      { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: ' ' }] } }] },
      { stage: 'OUTPUT' },
    ],
    [{}, { stage: 'JSON' }],
  ] as const)(
    'diagnoses rejected SDK responses without exposing output %#',
    async (overrides, expected) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { ai, fetch } = gemini({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'private-not-json' }] } }],
        ...overrides,
      })
      await expect(ai.generateStructured(identity, request, schema)).rejects.toMatchObject({
        status: 502,
      })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledExactlyOnceWith(expect.any(String))
      expect(JSON.parse(warn.mock.calls[0]![0])).toEqual({
        event: 'ai_response_rejected',
        operation: 'GENERATE_STRUCTURED',
        ...expected,
      })
    },
  )

  it('requests JSON with a bounded schema and reports the served version and token total', async () => {
    const { ai, fetch } = gemini({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [{ thought: true, text: 'hidden' }, { text: '{"items":[{"name":"ok"}]}' }],
          },
        },
      ],
      modelVersion: 'gemini-3.5-flash-lite-001',
      usageMetadata: { totalTokenCount: 90, candidatesTokenCount: 8 },
    })
    const result = await ai.generateStructured(
      identity,
      { ...request, maxOutputTokens: 100 },
      schema,
    )
    expect(result).toEqual({
      value: { items: [{ name: 'ok' }] },
      modelVersion: 'gemini-3.5-flash-lite-001',
      tokenCount: 90,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    )
    const body = JSON.parse(String(init?.body))
    expect(body.generationConfig).toMatchObject({
      maxOutputTokens: 100,
      responseMimeType: 'application/json',
      responseJsonSchema: { type: 'object', required: ['items'] },
    })
    expect(init?.body).not.toContain(request.requestKey)
    expect(init?.body).not.toContain(identity.id)
    expect(JSON.stringify(ai)).not.toContain(env.AI_API_KEY)
  })

  it('sends independent embedding inputs with the agreed dimension and preserves usage', async () => {
    const vector = Array(768).fill(0.25)
    const { ai, fetch, usage } = gemini({
      embeddings: [
        { values: vector, statistics: { tokenCount: 3 } },
        { values: vector, statistics: { tokenCount: 4 } },
      ],
    })
    expect(ai.metadata).toMatchObject({
      provider: 'gemini',
      embeddingModel: 'gemini-embedding-2',
      dimension: 768,
      formatVersion: 'gemini2-qa-v1',
    })
    await expect(
      ai.embed(identity, { requestKey: request.requestKey, inputs: ['a', 'b'] }),
    ).resolves.toMatchObject({ tokenCount: 7, value: [vector, vector] })
    expect(usage.finish).toHaveBeenCalledWith('usage-id', 'SUCCESS', 7)
    const [url, init] = fetch.mock.calls[0]!
    expect(String(url)).toContain('gemini-embedding-2:batchEmbedContents')
    expect(JSON.parse(String(init?.body)).requests).toMatchObject(
      ['a', 'b'].map((text) => ({
        outputDimensionality: 768,
        content: { parts: [{ text }] },
      })),
    )
  })

  it.each(['MAX_TOKENS', 'CONTINUATION', 'SAFETY'])(
    'rejects incomplete %s without requesting continuation',
    async (finishReason) => {
      const { ai, fetch, usage } = gemini({
        candidates: [
          { finishReason, continuationToken: 'mock', content: { parts: [{ text: 'partial' }] } },
        ],
        usageMetadata: { totalTokenCount: 27 },
      })
      await expect(ai.generateText(identity, request)).rejects.toMatchObject({
        reason: 'INVALID_PROVIDER_RESPONSE',
      })
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', 27)
    },
  )

  it.each([
    [400, 'PROVIDER_UNAVAILABLE', 503, 'SERVICE_UNAVAILABLE'],
    [403, 'AI_CONFIGURATION_ERROR', 500, 'INTERNAL_ERROR'],
    [429, 'PROVIDER_RATE_LIMITED', 429, 'RATE_LIMITED'],
    [503, 'PROVIDER_UNAVAILABLE', 503, 'SERVICE_UNAVAILABLE'],
    [504, 'PROVIDER_TIMEOUT', 504, 'UPSTREAM_TIMEOUT'],
  ] as const)(
    'maps %i, does not retry or leak provider details',
    async (status, reason, http, code) => {
      const secret = [env.AI_API_KEY, request.prompt, request.context[0], identity.id].join(' ')
      const logs = ['error', 'warn', 'log', 'info'] as const
      const spies = logs.map((method) => vi.spyOn(console, method).mockImplementation(() => {}))
      const { ai, fetch, usage } = gemini({ error: { message: secret, code: status } }, status)
      const error = await ai.generateText(identity, request).catch((e: unknown) => e)
      expect(error).toMatchObject({ reason, status: http, code })
      const serialized = JSON.stringify([error, String(error), spies.map((spy) => spy.mock.calls)])
      for (const part of secret.split(' ')) expect(serialized).not.toContain(part)
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(usage.reserve).toHaveBeenCalledTimes(1)
      expect(usage.finish).toHaveBeenCalledExactlyOnceWith('usage-id', 'FAILED', null)
    },
  )
})
