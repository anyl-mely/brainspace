import { deepStrictEqual } from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import { extractDocument } from '../documents/extract-document.js'
import { chunkDocument } from '../chunking/chunk-document.js'

import { parseFixtureVectorStore } from './fixture-vector-store.js'

import { retrieveChunks, type RetrievalResult } from './retrieve-chunks.js'

const fixtures = [
  {
    documentId: 'react-fundamentals',
    fileName: 'react-fundamentals.pdf',
  },
  {
    documentId: 'react-learning-notes',
    fileName: 'react-learning-notes.txt',
  },
]

const expectedQuestion = 'What is the purpose of the useEffect hook in React?'

const expectedPassage = 'The useEffect hook synchronizes a React component with an external system.'

const topK = 3

function printRanking(title: string, results: readonly RetrievalResult[]): void {
  console.log(`\n--- ${title} ---`)

  console.table(
    results.map(({ chunk, score }, index) => ({
      rank: index + 1,
      document: chunk.documentId,
      chunkIndex: chunk.chunkIndex,
      chunkId: chunk.chunkId.slice(0, 12),
      page: chunk.pageStart ?? 'N/A',
      score: score.toFixed(6),
    })),
  )
}

function matchesExpectedSource(result: RetrievalResult | undefined): boolean {
  if (!result) {
    return false
  }

  const { chunk } = result

  return (
    chunk.documentId === 'react-fundamentals' &&
    chunk.pageStart === 3 &&
    chunk.content.replace(/\s+/g, ' ').includes(expectedPassage)
  )
}

async function main(): Promise<void> {
  console.log('BrainSpace Semantic Retrieval')
  console.log('-----------------------------')

  const raw = await readFile(resolve('dist/fixture-vectors.json'), 'utf8')

  const store = parseFixtureVectorStore(JSON.parse(raw))

  if (store.embeddedChunks.length !== 8 || store.question !== expectedQuestion) {
    throw new Error('Unexpected fixture vector store.')
  }

  // Verify that the cached vectors refer to current chunks.
  const currentChunks = []

  for (const fixture of fixtures) {
    const data = await readFile(resolve('fixtures/documents', fixture.fileName))

    const document = await extractDocument(fixture.fileName, data)

    currentChunks.push(...chunkDocument(fixture.documentId, document))
  }

  deepStrictEqual(
    store.embeddedChunks.map(({ chunk }) => chunk),
    currentChunks,
  )

  console.log('Local Vector Store Validation: PASS')
  console.log('Source Chunk Integrity: PASS')

  console.table({
    provider: store.provider,
    model: store.model,
    dimension: store.dimension,
    documentVectors: store.embeddedChunks.length,
    queryDimension: store.queryEmbedding.values.length,
    topK,
    createdAt: store.createdAt,
  })

  console.log('\nQuestion:', store.question)

  // Diagnostic search across the synthetic fixture corpus.
  const corpusStartedAt = performance.now()

  const corpusResults = retrieveChunks(store.queryEmbedding, store.embeddedChunks, { topK })

  const corpusLatencyMs = performance.now() - corpusStartedAt

  printRanking('CORPUS SEARCH - ALL FIXTURES', corpusResults)

  const corpusHit = corpusResults.some(matchesExpectedSource)

  console.log('Corpus Top-3 Expected Source:', corpusHit ? 'PASS' : 'FAIL')

  console.log('Corpus retrieval latency:', corpusLatencyMs.toFixed(3), 'ms')

  // BrainSpace v1 uses a selected document as the scope.
  const scopedStartedAt = performance.now()

  const scopedResults = retrieveChunks(store.queryEmbedding, store.embeddedChunks, {
    topK,
    documentId: 'react-fundamentals',
  })

  const scopedLatencyMs = performance.now() - scopedStartedAt

  printRanking('DOCUMENT-SCOPED SEARCH', scopedResults)

  if (
    scopedResults.length !== topK ||
    scopedResults.some(({ chunk }) => chunk.documentId !== 'react-fundamentals')
  ) {
    throw new Error('Document scope validation failed.')
  }

  console.log('Document Scope Validation: PASS')

  const bestResult = scopedResults[0]

  if (!bestResult) {
    throw new Error('No retrieval result.')
  }

  console.log('\n--- TOP-1 SOURCE ---')

  console.log('Document:', bestResult.chunk.documentId)
  console.log('Page:', bestResult.chunk.pageStart)
  console.log('Chunk index:', bestResult.chunk.chunkIndex)
  console.log('Chunk ID:', bestResult.chunk.chunkId)
  console.log('Similarity:', bestResult.score.toFixed(6))

  console.log('\nSource content:')
  console.log(bestResult.chunk.content)

  const scopedHit = matchesExpectedSource(bestResult)

  console.log('\nScoped Top-1 Expected Source:', scopedHit ? 'PASS' : 'FAIL')

  console.log('Scoped retrieval latency:', scopedLatencyMs.toFixed(3), 'ms')

  if (!scopedHit) {
    throw new Error('Expected source was not ranked first.')
  }

  console.log('\nSemantic Retrieval Smoke Test: PASS')
  console.log('No external AI API request was made.')
}

main().catch(() => {
  console.error('Semantic Retrieval Smoke Test: FAIL')

  console.error('Check the vector store, source integrity and retrieval results.')

  process.exitCode = 1
})
