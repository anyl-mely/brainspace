import { GoogleGenAI } from '@google/genai'

import type { SpikeConfig } from '../config/env.js'

export function createGeminiClient(config: SpikeConfig): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: config.apiKey,

    enterprise: false,

    apiVersion: 'v1beta',

    httpOptions: {
      baseUrl: 'https://generativelanguage.googleapis.com',

      timeout: config.timeoutMs,

      retryOptions: {
        attempts: 1,
      },
    },
  })
}
