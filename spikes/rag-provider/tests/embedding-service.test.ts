import { describe, expect, it, vi } from 'vitest'

import type { EmbedContentParameters } from '@google/genai'

import type { SpikeConfig } from '../src/config/env.js'

import { chunkDocument } from '../src/chunking/chunk-document.js'

import { createEmbeddingService } from '../src/embeddings/embedding-service.js'
import { createGeminiEmbeddingTransport } from '../src/embeddings/gemini-embedding.js'

import type { EmbeddingInput } from '../src/embeddings/embedding.types.js'

const config: SpikeConfig = {
  provider: 'gemini',
  apiKey: 'fake-test-key',
  generationModel: 'gemini-3.5-flash-lite',
  embeddingModel: 'gemini-embedding-2',
  embeddingDimension: 768,
  timeoutMs: 30000,
}

function vector(marker = 1): number[] {
  return Array.from({ length: 768 }, (_, index) => (index === 0 ? marker : 0))
}

function createInputs(count: number): EmbeddingInput[] {
  return Array.from({ length: count }, (_, index) => {
    const chunks = chunkDocument(`document-${index}`, {
      fileName: 'test.txt',
      type: 'txt',
      totalPages: null,
      segments: [{ page: null, text: `React topic ${index}` }],
      emptyPages: [],
    })

    const chunk = chunks[0]

    if (!chunk) {
      throw new Error('Test fixture creation failed.')
    }

    return {
      chunk,
      title: 'React',
    }
  })
}

function createFakeTransport() {
  let marker = 0

  return vi.fn(async (inputs: readonly string[]) =>
    inputs.map(() => ({
      values: vector(++marker),
    })),
  )
}

describe('Embedding service', () => {
  it('processes sequential batches and preserves chunk mapping', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    const inputs = createInputs(6)

    const results = await service.embedChunks(inputs)

    expect(transport).toHaveBeenCalledTimes(2)

    expect(transport.mock.calls.map(([texts]) => texts.length)).toEqual([4, 2])

    expect(results.map((item) => item.chunk.chunkId)).toEqual(
      inputs.map((input) => input.chunk.chunkId),
    )

    expect(results.map((item) => item.embedding.values[0])).toEqual([1, 2, 3, 4, 5, 6])

    expect(results[0]?.embedding.model).toBe('gemini-embedding-2')

    expect(results[0]?.embedding.dimension).toBe(768)

    expect(results[0]?.embedding.formatVersion).toBe('gemini2-qa-v1')

    expect(transport.mock.calls[0]?.[0]?.[0]).toBe('title: React | text: React topic 0')
  })

  it('formats the question for Gemini Embedding 2', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    const result = await service.embedQuery('  What is React?  ')

    expect(transport).toHaveBeenCalledExactlyOnceWith([
      'task: question answering | query: What is React?',
    ])

    expect(result.values).toHaveLength(768)
  })

  it('rejects an empty question without calling the provider', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    await expect(service.embedQuery('   ')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })

    expect(transport).not.toHaveBeenCalled()
  })

  it('rejects empty document chunk lists', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    await expect(service.embedChunks([])).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })

    expect(transport).not.toHaveBeenCalled()
  })

  it('rejects duplicate chunk IDs before embedding', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    const input = createInputs(1)[0]!

    await expect(service.embedChunks([input, input])).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })

    expect(transport).not.toHaveBeenCalled()
  })

  it('validates all chunks before sending the first batch', async () => {
    const transport = createFakeTransport()
    const service = createEmbeddingService(transport, config)

    const inputs = createInputs(5)

    inputs[4]!.chunk.content = '   '

    await expect(service.embedChunks(inputs)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    })

    expect(transport).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'incorrect embedding count',
      response: [],
    },
    {
      name: 'incorrect dimension',
      response: [{ values: [1, 2, 3] }],
    },
    {
      name: 'non-finite values',
      response: [{ values: vector(Number.NaN) }],
    },
    {
      name: 'zero vector',
      response: [{ values: vector(0) }],
    },
    {
      name: 'missing response',
      response: undefined,
    },
  ])('rejects $name', async ({ response }) => {
    const transport = vi.fn(async () => response)

    const service = createEmbeddingService(transport, config)

    await expect(service.embedQuery('What is React?')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    })
  })

  it.each([
    {
      error: { status: 429 },
      code: 'PROVIDER_RATE_LIMIT',
    },
    {
      error: { status: 503 },
      code: 'PROVIDER_UNAVAILABLE',
    },
    {
      error: new DOMException('Timed out', 'TimeoutError'),
      code: 'PROVIDER_TIMEOUT',
    },
    {
      error: { status: 403 },
      code: 'PROVIDER_AUTH_ERROR',
    },
  ])('classifies $code without retrying', async ({ error, code }) => {
    const transport = vi.fn(async () => {
      throw error
    })

    const service = createEmbeddingService(transport, config)

    await expect(service.embedQuery('What is React?')).rejects.toMatchObject({ code })

    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('stops further batches and sanitizes provider errors', async () => {
    const secret = 'test-secret-must-not-leak'

    const transport = vi.fn(async () => {
      throw new Error(`Provider failure: ${secret}`)
    })

    const service = createEmbeddingService(transport, config)

    await expect(service.embedChunks(createInputs(6))).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      message: 'Embedding provider request failed.',
    })

    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('uses separate SDK Content objects for each embedding input', async () => {
    const embedContent = vi.fn(async (_params: EmbedContentParameters) => ({
      embeddings: [{ values: vector(1) }, { values: vector(2) }],
    }))

    const transport = createGeminiEmbeddingTransport({ embedContent }, config)

    const response = await transport(['First text', 'Second text'])

    expect(embedContent).toHaveBeenCalledExactlyOnceWith({
      model: 'gemini-embedding-2',
      contents: [
        {
          role: 'user',
          parts: [{ text: 'First text' }],
        },
        {
          role: 'user',
          parts: [{ text: 'Second text' }],
        },
      ],
      config: {
        outputDimensionality: 768,
      },
    })

    expect(response).toHaveLength(2)
  })
})
