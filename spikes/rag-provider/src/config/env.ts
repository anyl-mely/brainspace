import { z } from 'zod'

const envSchema = z.object({
  AI_PROVIDER: z.literal('gemini'),

  AI_API_KEY: z
    .string()
    .trim()
    .min(1)
    .refine((value) => value !== 'YOUR_GEMINI_API_KEY'),

  AI_MODEL: z.literal('gemini-3.5-flash-lite'),

  EMBEDDING_MODEL: z.literal('gemini-embedding-2'),

  EMBEDDING_DIMENSION: z.coerce.number().int().pipe(z.literal(768)),

  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000),
})

export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(env)

  if (!result.success) {
    const invalidFields = result.error.issues.map((issue) => issue.path.join('.')).join(', ')

    throw new Error(`Invalid environment configuration: ${invalidFields}`)
  }

  const data = result.data

  return {
    provider: data.AI_PROVIDER,
    apiKey: data.AI_API_KEY,
    generationModel: data.AI_MODEL,
    embeddingModel: data.EMBEDDING_MODEL,
    embeddingDimension: data.EMBEDDING_DIMENSION,
    timeoutMs: data.AI_TIMEOUT_MS,
  } as const
}

export type SpikeConfig = ReturnType<typeof readConfig>
