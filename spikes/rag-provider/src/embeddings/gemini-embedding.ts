import type { GoogleGenAI } from '@google/genai'

import type { SpikeConfig } from '../config/env.js'
import type { EmbeddingTransport } from './embedding.types.js'

export function createGeminiEmbeddingTransport(
  models: Pick<GoogleGenAI['models'], 'embedContent'>,
  config: SpikeConfig,
): EmbeddingTransport {
  return async (inputs) => {
    const response = await models.embedContent({
      model: config.embeddingModel,

      contents: inputs.map((text) => ({
        role: 'user',
        parts: [{ text }],
      })),

      config: {
        outputDimensionality: config.embeddingDimension,
      },
    })

    return response.embeddings
  }
}
