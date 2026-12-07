import type { DocumentChunk } from '../chunking/chunk.types.js'

import type { EmbeddedChunk, EmbeddingVector } from '../embeddings/embedding.types.js'

import { cosineSimilarity, vectorNorm } from './cosine-similarity.js'

export interface RetrievalOptions {
  topK: number
  documentId?: string
}

export interface RetrievalResult {
  chunk: DocumentChunk
  score: number
}

export const MAX_TOP_K = 10

function validateEmbedding(vector: EmbeddingVector): void {
  if (
    !vector.model.trim() ||
    !vector.formatVersion.trim() ||
    !Number.isInteger(vector.dimension) ||
    vector.dimension <= 0 ||
    vector.dimension !== vector.values.length
  ) {
    throw new Error('Invalid embedding metadata.')
  }

  vectorNorm(vector.values)
}

function assertCompatible(query: EmbeddingVector, document: EmbeddingVector): void {
  if (
    query.model !== document.model ||
    query.dimension !== document.dimension ||
    query.formatVersion !== document.formatVersion
  ) {
    throw new Error('Incompatible embedding metadata.')
  }
}

export function retrieveChunks(
  query: EmbeddingVector,
  candidates: readonly EmbeddedChunk[],
  options: RetrievalOptions,
): RetrievalResult[] {
  const { topK, documentId } = options

  if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K) {
    throw new Error('Invalid topK configuration.')
  }

  if (documentId !== undefined && !documentId.trim()) {
    throw new Error('Invalid document scope.')
  }

  validateEmbedding(query)

  // Restrict the candidate set before calculating similarity.
  const scopedCandidates =
    documentId === undefined
      ? candidates
      : candidates.filter(({ chunk }) => chunk.documentId === documentId)

  const seenIds = new Set<string>()

  const results = scopedCandidates.map(({ chunk, embedding }): RetrievalResult => {
    if (!chunk.chunkId.trim() || seenIds.has(chunk.chunkId)) {
      throw new Error('Invalid or duplicate chunk ID.')
    }

    seenIds.add(chunk.chunkId)

    assertCompatible(query, embedding)
    validateEmbedding(embedding)

    return {
      chunk,
      score: cosineSimilarity(query.values, embedding.values),
    }
  })

  results.sort((left, right) => {
    const scoreDifference = right.score - left.score

    if (scoreDifference !== 0) {
      return scoreDifference
    }

    // Stable ordering when two scores are equal.
    if (left.chunk.chunkId < right.chunk.chunkId) {
      return -1
    }

    if (left.chunk.chunkId > right.chunk.chunkId) {
      return 1
    }

    return 0
  })

  return results.slice(0, topK)
}
