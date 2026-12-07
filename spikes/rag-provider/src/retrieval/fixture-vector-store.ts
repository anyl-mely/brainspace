import { z } from 'zod'

import { EMBEDDING_FORMAT_VERSION } from '../embeddings/embedding.types.js'

const EMBEDDING_MODEL = 'gemini-embedding-2'
const EMBEDDING_DIMENSION = 768

const vectorSchema = z
  .array(z.number())
  .length(EMBEDDING_DIMENSION)
  .refine((values) => {
    const norm = Math.hypot(...values)

    return Number.isFinite(norm) && norm > 0
  })

const embeddingSchema = z.object({
  model: z.literal(EMBEDDING_MODEL),
  dimension: z.literal(EMBEDDING_DIMENSION),
  formatVersion: z.literal(EMBEDDING_FORMAT_VERSION),
  values: vectorSchema,
})

const chunkSchema = z
  .object({
    chunkId: z.string().regex(/^[a-f0-9]{64}$/),

    documentId: z.string().min(1),

    chunkIndex: z.number().int().nonnegative(),

    segmentIndex: z.number().int().nonnegative(),

    pageStart: z.number().int().positive().nullable(),

    pageEnd: z.number().int().positive().nullable(),

    startOffset: z.number().int().nonnegative(),

    endOffset: z.number().int().positive(),

    characterCount: z.number().int().positive(),

    content: z.string().trim().min(1),
  })
  .refine(
    (chunk) =>
      chunk.pageStart === chunk.pageEnd &&
      chunk.endOffset > chunk.startOffset &&
      chunk.endOffset - chunk.startOffset === chunk.content.length &&
      chunk.characterCount === Array.from(chunk.content).length,
  )

const fixtureVectorStoreSchema = z.object({
  createdAt: z.iso.datetime(),

  provider: z.literal('gemini'),

  model: z.literal(EMBEDDING_MODEL),

  dimension: z.literal(EMBEDDING_DIMENSION),

  embeddedChunks: z
    .array(
      z.object({
        chunk: chunkSchema,
        embedding: embeddingSchema,
      }),
    )
    .min(1)
    .max(100),

  question: z.string().trim().min(1).max(1000),

  queryEmbedding: embeddingSchema,
})

export type FixtureVectorStore = z.infer<typeof fixtureVectorStoreSchema>

export function parseFixtureVectorStore(input: unknown): FixtureVectorStore {
  const result = fixtureVectorStoreSchema.safeParse(input)

  if (!result.success) {
    throw new Error('Invalid local vector store.')
  }

  const store = result.data

  const ids = store.embeddedChunks.map(({ chunk }) => chunk.chunkId)

  if (new Set(ids).size !== ids.length) {
    throw new Error('Duplicate chunks in local vector store.')
  }

  return store
}
