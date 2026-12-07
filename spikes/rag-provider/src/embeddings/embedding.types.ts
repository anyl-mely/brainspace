import type { DocumentChunk } from '../chunking/chunk.types.js'

export const EMBEDDING_FORMAT_VERSION = 'gemini2-qa-v1'

export const EMBEDDING_BATCH_SIZE = 4

export interface EmbeddingVector {
  model: string
  dimension: number
  formatVersion: string
  values: number[]
}

export interface EmbeddingInput {
  chunk: DocumentChunk
  title: string
}

export interface EmbeddedChunk {
  chunk: DocumentChunk
  embedding: EmbeddingVector
}

export type EmbeddingTransport = (inputs: readonly string[]) => Promise<unknown>
