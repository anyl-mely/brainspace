import { z } from 'zod'
import { AiError } from './ai-error.js'

export const quotaPolicy = {
  dailyLimit: 20,
  concurrency: 2,
  timeoutMs: 30_000,
  expiryMs: 120_000,
} as const
export const limits = {
  promptBytes: 8_192,
  contextItems: 8,
  inputBytes: 24_576,
  outputBytes: 16_384,
  outputTokens: 1_024,
  embeddingBatch: 4,
  embeddingBytes: 4_096,
} as const

const settings = z.object({
  AI_PROVIDER: z.literal('gemini').default('gemini'),
  AI_GEMINI_FREE_TIER_CONFIRMED: z.literal('1'),
  AI_API_KEY: z
    .string()
    .trim()
    .min(1)
    .refine((key) => !/\s|^YOUR_GEMINI_API_KEY$/i.test(key)),
  AI_MODEL: z.literal('gemini-3.5-flash-lite').default('gemini-3.5-flash-lite'),
  EMBEDDING_MODEL: z.literal('gemini-embedding-2').default('gemini-embedding-2'),
  EMBEDDING_DIMENSION: z.coerce.number().int().pipe(z.literal(768)).default(768),
  AI_DAILY_REQUEST_LIMIT: z.coerce
    .number()
    .pipe(z.literal(quotaPolicy.dailyLimit))
    .default(quotaPolicy.dailyLimit),
  AI_MAX_CONCURRENT_REQUESTS: z.coerce
    .number()
    .pipe(z.literal(quotaPolicy.concurrency))
    .default(quotaPolicy.concurrency),
  AI_TIMEOUT_MS: z.coerce
    .number()
    .pipe(z.literal(quotaPolicy.timeoutMs))
    .default(quotaPolicy.timeoutMs),
})

export function readAiConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = settings.safeParse(env)
  if (!result.success) throw new AiError('AI_CONFIGURATION_ERROR')
  const data = result.data
  return {
    apiKey: data.AI_API_KEY,
    provider: data.AI_PROVIDER,
    generationModel: data.AI_MODEL,
    embeddingModel: data.EMBEDDING_MODEL,
    dimension: data.EMBEDDING_DIMENSION,
    timeoutMs: data.AI_TIMEOUT_MS,
    dailyLimit: data.AI_DAILY_REQUEST_LIMIT,
    concurrency: data.AI_MAX_CONCURRENT_REQUESTS,
  }
}

export type AiConfig = ReturnType<typeof readAiConfig>
