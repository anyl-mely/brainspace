import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import { readConfig } from '../config/env.js'
import { createGeminiClient } from '../providers/gemini-client.js'

import { extractDocument } from '../documents/extract-document.js'
import { chunkDocument } from '../chunking/chunk-document.js'

import { EmbeddingError } from './embedding-error.js'
import { createEmbeddingService } from './embedding-service.js'
import { createGeminiEmbeddingTransport } from './gemini-embedding.js'

import type { EmbeddingInput } from './embedding.types.js'

const fixtures = [
  {
    documentId: 'react-fundamentals',
    fileName: 'react-fundamentals.pdf',
    title: 'React Fundamentals',
  },
  {
    documentId: 'react-learning-notes',
    fileName: 'react-learning-notes.txt',
    title: 'React Learning Notes',
  },
]

const question = 'What is the purpose of the useEffect hook in React?'

async function main(): Promise<void> {
  const config = readConfig()
  const client = createGeminiClient(config)

  const transport = createGeminiEmbeddingTransport(client.models, config)

  let sdkCalls = 0
  let submittedInputs = 0

  const service = createEmbeddingService(async (inputs) => {
    sdkCalls++
    submittedInputs += inputs.length

    const startedAt = performance.now()

    const response = await transport(inputs)

    console.log({
      sdkCall: sdkCalls,
      inputCount: inputs.length,
      latencyMs: Math.round(performance.now() - startedAt),
    })

    return response
  }, config)

  const inputs: EmbeddingInput[] = []

  for (const fixture of fixtures) {
    const data = await readFile(resolve('fixtures/documents', fixture.fileName))

    const document = await extractDocument(fixture.fileName, data)

    const chunks = chunkDocument(fixture.documentId, document)

    inputs.push(
      ...chunks.map((chunk) => ({
        chunk,
        title: fixture.title,
      })),
    )
  }

  // Explicit live-test budget for the current fixtures.
  if (inputs.length !== 8) {
    throw new Error('Fixture chunk count changed. Review the request budget first.')
  }

  console.log('BrainSpace Embedding Smoke Test')
  console.log('-------------------------------')

  console.table({
    provider: config.provider,
    model: config.embeddingModel,
    dimension: config.embeddingDimension,
    documentChunks: inputs.length,
    questionInputs: 1,
    plannedInputCount: inputs.length + 1,
    plannedSdkCalls: 3,
  })

  const startedAt = performance.now()

  console.log('\n--- DOCUMENT EMBEDDINGS ---')

  const embeddedChunks = await service.embedChunks(inputs)

  console.table(
    embeddedChunks.map(({ chunk, embedding }) => ({
      document: chunk.documentId,
      index: chunk.chunkIndex,
      chunkId: chunk.chunkId.slice(0, 12),
      page: chunk.pageStart ?? 'N/A',
      dimension: embedding.values.length,
      norm: Math.hypot(...embedding.values).toFixed(6),
    })),
  )

  console.log('Document Embeddings: PASS')

  console.log('\n--- QUERY EMBEDDING ---')

  const queryEmbedding = await service.embedQuery(question)

  console.log('Question:', question)
  console.log('Dimension:', queryEmbedding.values.length)
  console.log('Norm:', Math.hypot(...queryEmbedding.values).toFixed(6))
  console.log('Query Embedding: PASS')

  if (embeddedChunks.length !== inputs.length || sdkCalls !== 3 || submittedInputs !== 9) {
    throw new Error('Unexpected smoke test execution count.')
  }

  const output = {
    createdAt: new Date().toISOString(),
    provider: config.provider,
    model: config.embeddingModel,
    dimension: config.embeddingDimension,
    embeddedChunks,
    question,
    queryEmbedding,
  }

  await writeFile(resolve('dist/fixture-vectors.json'), JSON.stringify(output, null, 2), 'utf8')

  console.table({
    documentVectors: embeddedChunks.length,
    queryVectors: 1,
    sdkCalls,
    submittedInputs,
    totalLatencyMs: Math.round(performance.now() - startedAt),
    localOutput: 'dist/fixture-vectors.json',
  })

  console.log('Vector Export: PASS')
  console.log('Embedding Smoke Test: PASS')
}

main().catch((error: unknown) => {
  if (error instanceof EmbeddingError) {
    console.error('Embedding Smoke Test: FAIL', {
      code: error.code,
      status: error.status ?? 'Unavailable',
    })
  } else {
    console.error('Embedding Smoke Test: FAIL - local execution error.')
  }

  process.exitCode = 1
})
