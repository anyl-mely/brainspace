import type { Database } from '../../database/client.js'
import { readAiConfig } from './ai-config.js'
import { createAiService, type AiService } from './ai.service.js'
import { createAiUsage } from './ai-usage.service.js'
import { createGeminiProvider } from './gemini.provider.js'

export { AiError } from './ai-error.js'
export type { AiService, AiResult } from './ai.service.js'
export type { AiProvider, ProviderMetadata } from './ai-provider.js'

export function indexingAi(db: Database, env: NodeJS.ProcessEnv = process.env) {
  if (env.AI_DOCUMENT_INDEXING_ENABLED !== '1' || env.NODE_ENV === 'test') return
  try {
    return createSharedAiService(db, env)
  } catch {
    console.warn('document_indexing_unavailable')
    return
  }
}

// Compose only when an AI consumer is enabled. CRUD startup needs no AI credentials.
export function createSharedAiService(
  db: Database,
  env: NodeJS.ProcessEnv = process.env,
): AiService {
  const config = readAiConfig(env)
  return createAiService(createGeminiProvider(config), createAiUsage(db), config.timeoutMs)
}
