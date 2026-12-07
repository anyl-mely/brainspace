import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import { extractDocument } from '../documents/extract-document.js'

import { chunkDocument } from './chunk-document.js'
import { CHUNKING_VERSION, DEFAULT_CHUNK_OPTIONS } from './chunk.types.js'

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

async function main(): Promise<void> {
  console.log('BrainSpace Text Chunking')
  console.log('------------------------')

  console.table({
    strategy: CHUNKING_VERSION,
    maxChars: DEFAULT_CHUNK_OPTIONS.maxChars,
    overlapChars: DEFAULT_CHUNK_OPTIONS.overlapChars,
  })

  let totalChunks = 0

  for (const fixture of fixtures) {
    const data = await readFile(resolve('fixtures/documents', fixture.fileName))

    const document = await extractDocument(fixture.fileName, data)

    const startedAt = performance.now()

    const chunks = chunkDocument(fixture.documentId, document)

    const latencyMs = performance.now() - startedAt

    if (chunks.length === 0) {
      throw new Error('No chunks were generated.')
    }

    const uniqueIds = new Set(chunks.map((chunk) => chunk.chunkId))

    if (uniqueIds.size !== chunks.length) {
      throw new Error('Duplicate chunk IDs detected.')
    }

    for (const chunk of chunks) {
      const segment = document.segments[chunk.segmentIndex]

      if (
        !segment ||
        segment.text.slice(chunk.startOffset, chunk.endOffset) !== chunk.content ||
        chunk.characterCount > DEFAULT_CHUNK_OPTIONS.maxChars ||
        chunk.pageStart !== segment.page ||
        chunk.pageEnd !== segment.page
      ) {
        throw new Error('Chunk integrity validation failed.')
      }
    }

    const repeatedChunks = chunkDocument(fixture.documentId, document)

    if (JSON.stringify(chunks) !== JSON.stringify(repeatedChunks)) {
      throw new Error('Chunking is not deterministic.')
    }

    totalChunks += chunks.length

    console.log(`\n--- ${fixture.fileName} ---`)

    console.table(
      chunks.map((chunk) => ({
        index: chunk.chunkIndex,
        chunkId: chunk.chunkId.slice(0, 12),
        page: chunk.pageStart ?? 'N/A',
        start: chunk.startOffset,
        end: chunk.endOffset,
        characters: chunk.characterCount,
      })),
    )

    for (const chunk of chunks) {
      console.log(`\nChunk ${chunk.chunkIndex} | Page ${chunk.pageStart ?? 'N/A'}`)

      console.log(chunk.content.replace(/\s+/g, ' ').slice(0, 140))
    }

    console.log('\nTotal chunks:', chunks.length)
    console.log('Chunking latency:', latencyMs.toFixed(2), 'ms')
    console.log('Chunk integrity: PASS')
    console.log('Deterministic IDs: PASS')
  }

  console.log('\nTotal chunks generated:', totalChunks)
  console.log('Text Chunking Smoke Test: PASS')
  console.log('No external AI API request was made.')
}

main().catch(() => {
  console.error('Text Chunking Smoke Test: FAIL')

  process.exitCode = 1
})
