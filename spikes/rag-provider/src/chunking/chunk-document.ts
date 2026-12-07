import { createHash } from 'node:crypto'

import type { ExtractedDocument } from '../documents/document.types.js'

import {
  CHUNKING_VERSION,
  DEFAULT_CHUNK_OPTIONS,
  type ChunkOptions,
  type DocumentChunk,
} from './chunk.types.js'

export const MAX_CHUNKS_PER_DOCUMENT = 100

export const MAX_EXTRACTED_TEXT_LENGTH = 100_000

function isWhitespace(value: string | undefined): boolean {
  return value !== undefined && /\s/u.test(value)
}

function validateOptions(options: Readonly<ChunkOptions>): void {
  const { maxChars, overlapChars } = options

  if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 2000) {
    throw new Error('Invalid maxChars configuration.')
  }

  if (
    !Number.isInteger(overlapChars) ||
    overlapChars < 0 ||
    overlapChars > Math.floor(maxChars / 2)
  ) {
    throw new Error('Invalid overlapChars configuration.')
  }
}

function createChunkId(
  documentId: string,
  segmentIndex: number,
  page: number | null,
  startOffset: number,
  endOffset: number,
  content: string,
  options: Readonly<ChunkOptions>,
): string {
  const identity = JSON.stringify([
    CHUNKING_VERSION,
    documentId,
    segmentIndex,
    page,
    startOffset,
    endOffset,
    options.maxChars,
    options.overlapChars,
    content,
  ])

  return createHash('sha256').update(identity, 'utf8').digest('hex')
}

function findChunkEnd(characters: string[], start: number, maxChars: number): number {
  const target = Math.min(start + maxChars, characters.length)

  if (
    target === characters.length ||
    isWhitespace(characters[target - 1]) ||
    isWhitespace(characters[target])
  ) {
    return target
  }

  const minimumEnd = start + Math.ceil(maxChars * 0.75)

  for (let candidate = target - 1; candidate >= minimumEnd; candidate--) {
    if (isWhitespace(characters[candidate])) {
      return candidate
    }
  }

  return target
}

function findNextStart(
  characters: string[],
  currentStart: number,
  end: number,
  overlapChars: number,
): number {
  const start = Math.max(currentStart + 1, end - overlapChars)

  if (start >= end || isWhitespace(characters[start]) || isWhitespace(characters[start - 1])) {
    return start
  }

  for (let candidate = start + 1; candidate < end; candidate++) {
    if (isWhitespace(characters[candidate])) {
      return candidate
    }
  }

  // Prefer a complete word when the overlap cannot contain it.
  if (isWhitespace(characters[end])) {
    return end
  }

  // Long uninterrupted text may require a fixed-size boundary.
  return start
}

export function chunkDocument(
  documentId: string,
  document: ExtractedDocument,
  options: Readonly<ChunkOptions> = DEFAULT_CHUNK_OPTIONS,
): DocumentChunk[] {
  validateOptions(options)

  if (!documentId.trim()) {
    throw new Error('Document ID is required.')
  }

  const extractedLength = document.segments.reduce(
    (total, segment) => total + segment.text.length,
    0,
  )

  if (extractedLength > MAX_EXTRACTED_TEXT_LENGTH) {
    throw new Error('Extracted text exceeds the spike limit.')
  }

  const chunks: DocumentChunk[] = []

  for (const [segmentIndex, segment] of document.segments.entries()) {
    const characters = Array.from(segment.text)

    // Map Unicode code-point positions to JavaScript UTF-16 offsets.
    const offsets = [0]
    let offset = 0

    for (const character of characters) {
      offset += character.length
      offsets.push(offset)
    }

    let start = 0

    while (start < characters.length) {
      while (start < characters.length && isWhitespace(characters[start])) {
        start++
      }

      if (start >= characters.length) {
        break
      }

      const end = findChunkEnd(characters, start, options.maxChars)

      let trimmedEnd = end

      while (trimmedEnd > start && isWhitespace(characters[trimmedEnd - 1])) {
        trimmedEnd--
      }

      const startOffset = offsets[start]
      const endOffset = offsets[trimmedEnd]

      if (startOffset === undefined || endOffset === undefined) {
        throw new Error('Invalid chunk offsets.')
      }

      const content = segment.text.slice(startOffset, endOffset)

      if (content.length > 0) {
        if (chunks.length >= MAX_CHUNKS_PER_DOCUMENT) {
          throw new Error('Document exceeds the maximum chunk count.')
        }

        chunks.push({
          chunkId: createChunkId(
            documentId,
            segmentIndex,
            segment.page,
            startOffset,
            endOffset,
            content,
            options,
          ),

          documentId,
          chunkIndex: chunks.length,
          segmentIndex,

          pageStart: segment.page,
          pageEnd: segment.page,

          startOffset,
          endOffset,
          characterCount: trimmedEnd - start,

          content,
        })
      }

      if (end >= characters.length) {
        break
      }

      start = findNextStart(characters, start, end, options.overlapChars)
    }
  }

  return chunks
}
