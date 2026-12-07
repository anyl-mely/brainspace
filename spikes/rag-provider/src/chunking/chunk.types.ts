export interface ChunkOptions {
  maxChars: number
  overlapChars: number
}

export interface DocumentChunk {
  chunkId: string
  documentId: string
  chunkIndex: number
  segmentIndex: number

  pageStart: number | null
  pageEnd: number | null

  startOffset: number
  endOffset: number
  characterCount: number

  content: string
}

export const DEFAULT_CHUNK_OPTIONS: Readonly<ChunkOptions> = {
  maxChars: 420,
  overlapChars: 80,
}

export const CHUNKING_VERSION = 'word-aware-char-v1'
