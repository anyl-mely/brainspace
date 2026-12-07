import { describe, expect, it } from 'vitest'

import type { EmbeddedChunk, EmbeddingVector } from '../src/embeddings/embedding.types.js'

import { EMBEDDING_FORMAT_VERSION } from '../src/embeddings/embedding.types.js'

import { cosineSimilarity } from '../src/retrieval/cosine-similarity.js'

import { retrieveChunks } from '../src/retrieval/retrieve-chunks.js'

import { parseFixtureVectorStore } from '../src/retrieval/fixture-vector-store.js'

function makeEmbedding(values: number[]): EmbeddingVector {
  return {
    model: 'gemini-embedding-2',
    dimension: values.length,
    formatVersion: EMBEDDING_FORMAT_VERSION,
    values,
  }
}

function makeItem(id: string, documentId: string, values: number[]): EmbeddedChunk {
  const content = 'Original test source.'

  return {
    chunk: {
      chunkId: id,
      documentId,
      chunkIndex: 0,
      segmentIndex: 0,
      pageStart: 1,
      pageEnd: 1,
      startOffset: 0,
      endOffset: content.length,
      characterCount: content.length,
      content,
    },
    embedding: makeEmbedding(values),
  }
}

function vector768(): number[] {
  return Array.from({ length: 768 }, (_, index) => (index === 0 ? 1 : 0))
}

function makeStore() {
  return {
    createdAt: '2026-12-07T04:40:25.168Z',
    provider: 'gemini',
    model: 'gemini-embedding-2',
    dimension: 768,
    embeddedChunks: [makeItem('a'.repeat(64), 'react-fundamentals', vector768())],
    question: 'What is React?',
    queryEmbedding: makeEmbedding(vector768()),
  }
}

describe('Cosine similarity', () => {
  it.each([
    {
      left: [1, 0],
      right: [1, 0],
      expected: 1,
    },
    {
      left: [1, 0],
      right: [0, 1],
      expected: 0,
    },
    {
      left: [1, 0],
      right: [-1, 0],
      expected: -1,
    },
    {
      left: [1, 2],
      right: [2, 4],
      expected: 1,
    },
  ])('calculates similarity $expected', ({ left, right, expected }) => {
    expect(cosineSimilarity(left, right)).toBeCloseTo(expected, 10)
  })

  it.each([
    {
      name: 'empty vectors',
      left: [],
      right: [],
    },
    {
      name: 'different dimensions',
      left: [1, 0],
      right: [1],
    },
    {
      name: 'zero vector',
      left: [0, 0],
      right: [1, 0],
    },
    {
      name: 'NaN values',
      left: [Number.NaN, 1],
      right: [1, 0],
    },
    {
      name: 'infinite values',
      left: [Number.POSITIVE_INFINITY, 1],
      right: [1, 0],
    },
  ])('rejects $name', ({ left, right }) => {
    expect(() => cosineSimilarity(left, right)).toThrow()
  })
})

describe('Semantic retrieval', () => {
  const query = makeEmbedding([1, 0, 0])

  it('ranks candidates by similarity and returns topK', () => {
    const candidates = [
      makeItem('b', 'doc-1', [0, 1, 0]),
      makeItem('a', 'doc-1', [1, 0, 0]),
      makeItem('c', 'doc-1', [1, 1, 0]),
    ]

    const results = retrieveChunks(query, candidates, { topK: 2 })

    expect(results.map(({ chunk }) => chunk.chunkId)).toEqual(['a', 'c'])

    expect(results[0]?.score).toBeCloseTo(1)

    expect(results[1]?.score).toBeCloseTo(Math.SQRT1_2)
  })

  it('filters document scope before comparing vectors', () => {
    const candidates = [makeItem('a', 'doc-1', [1, 1, 0]), makeItem('b', 'doc-2', [1, 0])]

    const results = retrieveChunks(query, candidates, {
      topK: 3,
      documentId: 'doc-1',
    })

    expect(results).toHaveLength(1)

    expect(results[0]?.chunk.documentId).toBe('doc-1')
  })

  it('returns an empty result for an unmatched scope', () => {
    const candidates = [makeItem('a', 'doc-1', [1, 0, 0])]

    expect(
      retrieveChunks(query, candidates, {
        topK: 3,
        documentId: 'missing-document',
      }),
    ).toEqual([])
  })

  it('rejects invalid topK configuration', () => {
    for (const topK of [0, -1, 1.5, 11]) {
      expect(() => retrieveChunks(query, [], { topK })).toThrow('Invalid topK')
    }
  })

  const incompatibleMetadata: Partial<EmbeddingVector>[] = [
    { model: 'different-model' },
    { dimension: 4 },
    { formatVersion: 'different-format' },
  ]

  it.each(incompatibleMetadata)('rejects incompatible embedding metadata %j', (metadata) => {
    const candidate = makeItem('a', 'doc-1', [1, 0, 0])

    candidate.embedding = {
      ...candidate.embedding,
      ...metadata,
    }

    expect(() =>
      retrieveChunks(query, [candidate], {
        topK: 1,
      }),
    ).toThrow('Incompatible embedding metadata')
  })

  it('rejects duplicate chunk IDs', () => {
    const candidate = makeItem('a', 'doc-1', [1, 0, 0])

    expect(() => retrieveChunks(query, [candidate, candidate], { topK: 2 })).toThrow(
      'duplicate chunk ID',
    )
  })

  it('uses deterministic ordering for equal scores', () => {
    const candidates = [makeItem('b', 'doc-1', [1, 0, 0]), makeItem('a', 'doc-1', [1, 0, 0])]

    const results = retrieveChunks(query, candidates, { topK: 2 })

    expect(results.map(({ chunk }) => chunk.chunkId)).toEqual(['a', 'b'])
  })

  it('rejects an invalid query even without candidates', () => {
    expect(() => retrieveChunks(makeEmbedding([0, 0, 0]), [], { topK: 1 })).toThrow(
      'Invalid vector norm',
    )
  })
})

describe('Local fixture vector store', () => {
  it('parses a valid vector store', () => {
    const store = makeStore()

    expect(parseFixtureVectorStore(store)).toEqual(store)
  })

  it('rejects incorrect document vector dimensions', () => {
    const store = makeStore()

    store.embeddedChunks[0]!.embedding.values.pop()

    expect(() => parseFixtureVectorStore(store)).toThrow('Invalid local vector store')
  })

  it('rejects a zero query vector', () => {
    const store = makeStore()

    store.queryEmbedding.values.fill(0)

    expect(() => parseFixtureVectorStore(store)).toThrow('Invalid local vector store')
  })

  it('rejects inconsistent chunk offsets', () => {
    const store = makeStore()

    store.embeddedChunks[0]!.chunk.endOffset++

    expect(() => parseFixtureVectorStore(store)).toThrow('Invalid local vector store')
  })

  it('rejects duplicate chunk IDs in the store', () => {
    const store = makeStore()

    store.embeddedChunks.push(structuredClone(store.embeddedChunks[0]!))

    expect(() => parseFixtureVectorStore(store)).toThrow('Duplicate chunks')
  })
})
