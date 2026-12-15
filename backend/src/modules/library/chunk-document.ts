import { createHash } from 'node:crypto'
import { limits } from '../ai/ai-config.js'
import { MAX_TEXT, ProcessingError, type Segment } from './document-text.js'

export const CHUNKING_VERSION = 'word-aware-char-v1'
const SIZE = 420
const OVERLAP = 80
export const MAX_CHUNKS = 100

function chunkId(
  documentId: string,
  segmentIndex: number,
  page: number | null,
  startOffset: number,
  endOffset: number,
  content: string,
) {
  const identity = JSON.stringify([
    CHUNKING_VERSION,
    documentId,
    segmentIndex,
    page,
    startOffset,
    endOffset,
    SIZE,
    OVERLAP,
    content,
  ])
  const bytes = createHash('sha256').update(identity).digest().subarray(0, 16)
  // UUIDv8, RFC variant. Keep 122 bits of the digest.
  bytes[6] = (bytes[6]! & 0x0f) | 0x80
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}

const space = (c?: string) => c !== undefined && /\s/u.test(c)

function boundary(chars: string[], start: number) {
  const target = Math.min(start + SIZE, chars.length)
  if (target === chars.length || space(chars[target]) || space(chars[target - 1])) return target
  // Prefer a word boundary in the last quarter of the window.
  for (let i = target - 1; i >= start + SIZE * 0.75; i--) {
    if (space(chars[i])) return i
  }
  return target
}

function overlapStart(chars: string[], end: number) {
  const first = end - OVERLAP
  if (space(chars[first - 1])) return first
  for (let i = first; i < end; i++) {
    if (space(chars[i])) return i
  }
  return space(chars[end]) ? end : first
}

export function chunkDocument(documentId: string, segments: Segment[]) {
  if (!documentId.trim() || !segments.length) throw new ProcessingError('EMPTY_DOCUMENT')
  let length = 0
  let lastPage = 0
  for (const { page, text } of segments) {
    if (
      !text.trim() ||
      /[\p{Cs}\0]/u.test(text) ||
      (page === null
        ? segments.length !== 1
        : !Number.isInteger(page) || page <= lastPage || page > 100)
    )
      throw new ProcessingError('INVALID_TEXT_CONTENT')
    lastPage = page ?? 0
    length += text.length + (length ? 2 : 0)
    if (length > MAX_TEXT) throw new ProcessingError('TEXT_LIMIT_EXCEEDED')
  }
  const chunks = []
  for (const [segmentIndex, { page, text }] of segments.entries()) {
    const chars = Array.from(text)
    // Segment-local, end-exclusive UTF-16 offsets, even for astral characters.
    const offsets = [0]
    for (const c of chars) offsets.push(offsets[offsets.length - 1]! + c.length)
    let start = 0
    while (start < chars.length) {
      while (space(chars[start])) start++
      if (start === chars.length) break
      const end = boundary(chars, start)
      let trimmed = end
      while (space(chars[trimmed - 1])) trimmed--
      const startOffset = offsets[start]!
      const endOffset = offsets[trimmed]!
      const content = text.slice(startOffset, endOffset)
      if (chunks.length >= MAX_CHUNKS || Buffer.byteLength(content) > limits.embeddingBytes)
        throw new ProcessingError('CHUNK_LIMIT_EXCEEDED')
      chunks.push({
        id: chunkId(documentId, segmentIndex, page, startOffset, endOffset, content),
        documentId,
        chunkIndex: chunks.length,
        segmentIndex,
        pageStart: page,
        pageEnd: page,
        startOffset,
        endOffset,
        content,
      })
      if (end === chars.length) break
      start = overlapStart(chars, end)
    }
  }
  return { extractedText: segments.map((s) => s.text).join('\n\n'), chunks }
}
