import { z } from 'zod'

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  CLIENT_URL: z.string().default('http://localhost:5173'),
})

export function readEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(source)

  if (!result.success) {
    throw new Error('Invalid backend environment configuration.')
  }

  const data = result.data

  if (data.NODE_ENV === 'production' && !source.CLIENT_URL) {
    throw new Error('CLIENT_URL is required in production.')
  }

  const clientOrigins = data.CLIENT_URL.split(',').map((value) => value.trim())

  for (const origin of clientOrigins) {
    let url: URL

    try {
      url = new URL(origin)
    } catch {
      throw new Error('Invalid CLIENT_URL configuration.')
    }

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.origin !== origin ||
      (data.NODE_ENV === 'production' && url.protocol !== 'https:')
    ) {
      throw new Error('Invalid CLIENT_URL configuration.')
    }
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    clientOrigins,
  }
}

export type AppConfig = ReturnType<typeof readEnv>
