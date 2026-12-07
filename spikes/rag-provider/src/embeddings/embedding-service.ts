import { z } from 'zod'

import type { SpikeConfig } from '../config/env.js'

import { classifyProviderError, EmbeddingError } from './embedding-error.js'

import {
  EMBEDDING_BATCH_SIZE,
  EMBEDDING_FORMAT_VERSION,
  type EmbeddedChunk,
  type EmbeddingInput,
  type EmbeddingTransport,
  type EmbeddingVector,
} from './embedding.types.js'

type EmbeddingConfig = Pick<SpikeConfig, 'embeddingModel' | 'embeddingDimension'>

export function createEmbeddingService(transport: EmbeddingTransport, config: EmbeddingConfig) {
  const vectorSchema = z.object({
    values: z.array(z.number()).length(config.embeddingDimension),
  })

  async function embedBatch(inputs: readonly string[]): Promise<EmbeddingVector[]> {
    if (inputs.length === 0 || inputs.length > EMBEDDING_BATCH_SIZE) {
      throw new EmbeddingError('INVALID_INPUT', 'Invalid embedding batch size.')
    }

    let response: unknown

    try {
      response = await transport(inputs)
    } catch (error) {
      throw classifyProviderError(error)
    }

    const result = z.array(vectorSchema).length(inputs.length).safeParse(response)

    if (!result.success) {
      throw new EmbeddingError(
        'INVALID_RESPONSE',
        'Unexpected embedding count, dimension or values.',
      )
    }

    return result.data.map(({ values }) => {
      const norm = Math.hypot(...values)

      if (!Number.isFinite(norm) || norm === 0) {
        throw new EmbeddingError('INVALID_RESPONSE', 'Embedding vector has an invalid norm.')
      }

      return {
        model: config.embeddingModel,
        dimension: config.embeddingDimension,
        formatVersion: EMBEDDING_FORMAT_VERSION,
        values,
      }
    })
  }

  async function embedChunks(inputs: readonly EmbeddingInput[]): Promise<EmbeddedChunk[]> {
    if (inputs.length === 0 || inputs.length > 100) {
      throw new EmbeddingError('INVALID_INPUT', 'Invalid document chunk count.')
    }

    const ids = new Set<string>()

    // Validate all inputs before making any provider requests.
    for (const { chunk, title } of inputs) {
      if (
        !chunk.chunkId.trim() ||
        !chunk.content.trim() ||
        chunk.content.length > 4000 ||
        title.length > 200 ||
        ids.has(chunk.chunkId)
      ) {
        throw new EmbeddingError('INVALID_INPUT', 'Invalid or duplicate document chunk.')
      }

      ids.add(chunk.chunkId)
    }

    const embeddedChunks: EmbeddedChunk[] = []

    for (let offset = 0; offset < inputs.length; offset += EMBEDDING_BATCH_SIZE) {
      const batch = inputs.slice(offset, offset + EMBEDDING_BATCH_SIZE)

      const texts = batch.map(
        ({ chunk, title }) => `title: ${title.trim() || 'none'} | text: ${chunk.content}`,
      )

      const vectors = await embedBatch(texts)

      for (const [index, embedding] of vectors.entries()) {
        const input = batch[index]

        if (!input) {
          throw new EmbeddingError(
            'INVALID_RESPONSE',
            'Embedding result cannot be mapped to a chunk.',
          )
        }

        embeddedChunks.push({
          chunk: input.chunk,
          embedding,
        })
      }
    }

    return embeddedChunks
  }

  async function embedQuery(question: string): Promise<EmbeddingVector> {
    const normalizedQuestion = question.trim()

    if (normalizedQuestion.length === 0 || normalizedQuestion.length > 1000) {
      throw new EmbeddingError('INVALID_INPUT', 'Invalid question length.')
    }

    const vectors = await embedBatch([`task: question answering | query: ${normalizedQuestion}`])

    const embedding = vectors[0]

    if (!embedding) {
      throw new EmbeddingError('INVALID_RESPONSE', 'Query embedding is missing.')
    }

    return embedding
  }

  return {
    embedChunks,
    embedQuery,
  }
}
