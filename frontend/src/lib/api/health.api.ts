import { z } from 'zod'

import { apiRequest } from './api-client'

export function getHealth(signal?: AbortSignal) {
  return apiRequest(
    '/health',
    z.object({
      status: z.literal('ok'),
      service: z.literal('brainspace-api'),
    }),
    {
      method: 'GET',
      signal: signal ?? null,
    },
  )
}
