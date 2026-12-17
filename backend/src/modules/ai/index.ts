import type { Database } from '../../database/client.js'
import { readAiConfig } from './ai-config.js'
import { createAiService, type AiService } from './ai.service.js'
import { createAiUsage } from './ai-usage.service.js'
import { createGeminiProvider } from './gemini.provider.js'

export { AiError } from './ai-error.js'
export type { AiService, AiResult } from './ai.service.js'
export type { AiProvider, ProviderMetadata } from './ai-provider.js'

export function indexingAi(db: Database, env: NodeJS.ProcessEnv = process.env) {
  if (env.AI_DOCUMENT_INDEXING_ENABLED === '1') return aiConsumers(db, env).indexing
}

export function aiConsumers(
  db: Database,
  env: NodeJS.ProcessEnv = process.env,
): {
  indexing?: AiService
  tutor?: AiService
  flashcards?: AiService
  quizzes?: AiService
  learningPaths?: AiService
} {
  const learningPaths = env.AI_LEARNING_PATH_GENERATION_ENABLED === '1'
  const indexing = env.AI_DOCUMENT_INDEXING_ENABLED === '1'
  const tutor = env.AI_TUTOR_ENABLED === '1'
  const quizzes = env.AI_QUIZ_GENERATION_ENABLED === '1'
  const flashcards = env.AI_FLASHCARD_GENERATION_ENABLED === '1'
  if ((!indexing && !tutor && !flashcards && !quizzes && !learningPaths) || env.NODE_ENV === 'test')
    return {}
  try {
    const ai = createSharedAiService(db, env)
    return {
      ...(indexing && { indexing: ai }),
      ...(tutor && { tutor: ai }),
      ...(flashcards && { flashcards: ai }),
      ...(quizzes && { quizzes: ai }),
      ...(learningPaths && { learningPaths: ai }),
    }
  } catch {
    console.warn(
      indexing && !tutor && !flashcards && !quizzes && !learningPaths
        ? 'document_indexing_unavailable'
        : 'ai_service_unavailable',
    )
    return {}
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
