import { describe, expect, it } from 'vitest'

import type { ExtractedDocument } from '../src/documents/document.types.js'

import {
  chunkDocument,
  MAX_CHUNKS_PER_DOCUMENT,
  MAX_EXTRACTED_TEXT_LENGTH,
} from '../src/chunking/chunk-document.js'

function createTxt(text: string): ExtractedDocument {
  return {
    fileName: 'test.txt',
    type: 'txt',
    totalPages: null,
    segments: [{ page: null, text }],
    emptyPages: [],
  }
}

describe('Text chunking', () => {
  it('preserves PDF page metadata and document chunk order', () => {
    const document: ExtractedDocument = {
      fileName: 'react.pdf',
      type: 'pdf',
      totalPages: 3,
      segments: [
        { page: 1, text: 'React components and props.' },
        { page: 3, text: 'React state and effects.' },
      ],
      emptyPages: [2],
    }

    const chunks = chunkDocument('pdf-1', document)

    expect(chunks.map((chunk) => chunk.chunkIndex)).toEqual([0, 1])

    expect(chunks.map((chunk) => chunk.segmentIndex)).toEqual([0, 1])

    expect(chunks.map((chunk) => chunk.pageStart)).toEqual([1, 3])

    expect(chunks.map((chunk) => chunk.pageEnd)).toEqual([1, 3])
  })

  it('does not assign artificial page numbers to TXT documents', () => {
    const chunks = chunkDocument('txt-1', createTxt('React Hooks'))

    expect(chunks).toHaveLength(1)
    expect(chunks[0]?.pageStart).toBeNull()
    expect(chunks[0]?.pageEnd).toBeNull()
  })

  it('applies fixed-size overlap to uninterrupted text', () => {
    const chunks = chunkDocument('txt-1', createTxt('abcdefghijklmno'), {
      maxChars: 10,
      overlapChars: 3,
    })

    expect(chunks.map((chunk) => chunk.content)).toEqual(['abcdefghij', 'hijklmno'])

    expect(chunks[0]?.endOffset).toBe(10)
    expect(chunks[1]?.startOffset).toBe(7)
  })

  it('prefers a word boundary when splitting text', () => {
    const chunks = chunkDocument('txt-1', createTxt('alpha beta gamma delta'), {
      maxChars: 13,
      overlapChars: 0,
    })

    expect(chunks.map((chunk) => chunk.content)).toEqual(['alpha beta', 'gamma delta'])
  })

  it('preserves overlapping words when possible', () => {
    const chunks = chunkDocument('txt-1', createTxt('alpha beta gamma delta'), {
      maxChars: 16,
      overlapChars: 6,
    })

    expect(chunks.map((chunk) => chunk.content)).toEqual(['alpha beta gamma', 'gamma delta'])
  })

  it('preserves Unicode characters and valid UTF-16 offsets', () => {
    const text = 'A😀B😀C'

    const chunks = chunkDocument('unicode-1', createTxt(text), {
      maxChars: 3,
      overlapChars: 1,
    })

    expect(chunks.map((chunk) => chunk.content)).toEqual(['A😀B', 'B😀C'])

    for (const chunk of chunks) {
      expect(text.slice(chunk.startOffset, chunk.endOffset)).toBe(chunk.content)

      expect(Array.from(chunk.content)).toHaveLength(chunk.characterCount)

      expect(chunk.characterCount).toBeLessThanOrEqual(3)
    }
  })

  it('does not create chunks from whitespace-only segments', () => {
    expect(chunkDocument('empty-1', createTxt(' \n\t '))).toEqual([])
  })

  it('generates deterministic chunk IDs', () => {
    const document = createTxt('React components')

    const first = chunkDocument('txt-1', document)

    const second = chunkDocument('txt-1', document)

    expect(first).toEqual(second)

    expect(first[0]?.chunkId).toMatch(/^[a-f0-9]{64}$/)
  })

  it('generates different IDs for different documents', () => {
    const document = createTxt('React components')

    const first = chunkDocument('txt-1', document)

    const second = chunkDocument('txt-2', document)

    expect(first[0]?.chunkId).not.toBe(second[0]?.chunkId)
  })

  it('generates different IDs when content changes', () => {
    const first = chunkDocument('txt-1', createTxt('React components'))

    const second = chunkDocument('txt-1', createTxt('React state'))

    expect(first[0]?.chunkId).not.toBe(second[0]?.chunkId)
  })

  it.each([
    { maxChars: 0, overlapChars: 0 },
    { maxChars: Number.NaN, overlapChars: 0 },
    { maxChars: 10.5, overlapChars: 1 },
    { maxChars: 10, overlapChars: -1 },
    { maxChars: 10, overlapChars: 6 },
  ])('rejects invalid chunk configuration: %j', (options) => {
    expect(() => chunkDocument('txt-1', createTxt('React'), options)).toThrow()
  })

  it('rejects documents exceeding the chunk count limit', () => {
    const document = createTxt('a'.repeat(MAX_CHUNKS_PER_DOCUMENT + 1))

    expect(() =>
      chunkDocument('txt-1', document, {
        maxChars: 1,
        overlapChars: 0,
      }),
    ).toThrow('maximum chunk count')
  })

  it('rejects excessive extracted text length', () => {
    const document = createTxt('a'.repeat(MAX_EXTRACTED_TEXT_LENGTH + 1))

    expect(() => chunkDocument('txt-1', document)).toThrow('spike limit')
  })

  it('requires a document ID', () => {
    expect(() => chunkDocument(' ', createTxt('React'))).toThrow('Document ID is required')
  })
})
