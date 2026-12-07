import { z } from 'zod'

import { apiRequest } from './api-client'

export function getHealth(signal?: AbortSignal) {
  return apiRequest('/health', z.json(), {
    method: 'GET',
    signal: signal ?? null,
  })
}
