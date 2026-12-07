import { readConfig } from './config/env.js'
import { createGeminiClient } from './providers/gemini-client.js'

function main(): void {
  const config = readConfig()

  const client = createGeminiClient(config)

  console.log('BrainSpace RAG Provider Spike')
  console.log('--------------------------------')

  console.table({
    provider: config.provider,
    generationModel: config.generationModel,
    embeddingModel: config.embeddingModel,
    embeddingDimension: config.embeddingDimension,
    timeoutMs: config.timeoutMs,
  })

  if (!client.models) {
    throw new Error('Gemini SDK initialization failed')
  }

  console.log('Gemini SDK initialization: PASS')
  console.log('No external API request was made.')
  console.log('Spike architecture is ready.')
}

try {
  main()
} catch {
  console.error('Spike initialization failed. Check local configuration.')

  process.exitCode = 1
}
