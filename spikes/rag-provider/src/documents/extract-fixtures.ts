import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'

import { DocumentError } from './document-error.js'
import { extractDocument } from './extract-document.js'

const fixtures = ['react-fundamentals.pdf', 'react-learning-notes.txt']

async function main(): Promise<void> {
  console.log('BrainSpace Document Extraction')
  console.log('------------------------------')

  for (const fileName of fixtures) {
    const filePath = resolve('fixtures/documents', fileName)

    const data = await readFile(filePath)

    const startedAt = performance.now()

    const document = await extractDocument(fileName, data)

    const totalCharacters = document.segments.reduce(
      (total, segment) => total + segment.text.length,
      0,
    )

    console.log(`\n--- ${fileName} ---`)

    console.table({
      type: document.type,
      fileSizeBytes: data.byteLength,
      totalPages: document.totalPages,
      segments: document.segments.length,
      totalCharacters,
      emptyPages: document.emptyPages.join(', ') || 'None',
      latencyMs: Math.round(performance.now() - startedAt),
    })

    for (const segment of document.segments) {
      console.log(`\nPage: ${segment.page ?? 'N/A'}`)

      console.log('Preview:', segment.text.replace(/\s+/g, ' ').slice(0, 120))
    }

    console.log(`Extraction ${fileName}: PASS`)
  }

  console.log('\nDocument Extraction Smoke Test: PASS')
  console.log('No external AI API request was made.')
}

main().catch((error: unknown) => {
  if (error instanceof DocumentError) {
    console.error(`Extraction failed: ${error.code}`)
  } else {
    console.error('Unexpected document extraction error.')
  }

  process.exitCode = 1
})
