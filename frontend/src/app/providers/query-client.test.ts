import { describe, expect, it, vi } from 'vitest'

import { ApiError } from '../../lib/api/api-error'
import { createQueryClient } from './query-client'

describe('QueryClient retry policy', () => {
  it.each([
    {
      name: 'HTTP 401',
      error: new ApiError('Unauthorized', {
        code: 'UNAUTHORIZED',
        status: 401,
      }),
      attempts: 1,
    },
    {
      name: 'HTTP 403',
      error: new ApiError('Forbidden', {
        code: 'FORBIDDEN',
        status: 403,
      }),
      attempts: 1,
    },
    {
      name: 'HTTP 429',
      error: new ApiError('Too many requests', {
        code: 'RATE_LIMIT_EXCEEDED',
        status: 429,
      }),
      attempts: 1,
    },
    {
      name: 'Invalid response',
      error: new ApiError('Invalid response', {
        code: 'INVALID_RESPONSE',
        status: 200,
      }),
      attempts: 1,
    },
    {
      name: 'Network error',
      error: new ApiError('Connection failed', {
        code: 'NETWORK_ERROR',
      }),
      attempts: 2,
    },
    {
      name: 'HTTP 503',
      error: new ApiError('Service unavailable', {
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
      }),
      attempts: 2,
    },
  ])('uses $attempts total attempt(s) for $name', async ({ error, attempts }) => {
    const client = createQueryClient()

    const queryFn = vi.fn().mockRejectedValue(error)

    try {
      await expect(
        client.fetchQuery({
          queryKey: ['test', 'retry'],
          queryFn,
          retryDelay: 0,
        }),
      ).rejects.toBe(error)

      expect(queryFn).toHaveBeenCalledTimes(attempts)
    } finally {
      client.clear()
    }
  })

  it('recovers after a transient network failure', async () => {
    const client = createQueryClient()

    const queryFn = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError('Connection failed', {
          code: 'NETWORK_ERROR',
        }),
      )
      .mockResolvedValueOnce({ status: 'ok' })

    try {
      await expect(
        client.fetchQuery({
          queryKey: ['test', 'recovery'],
          queryFn,
          retryDelay: 0,
        }),
      ).resolves.toEqual({ status: 'ok' })

      expect(queryFn).toHaveBeenCalledTimes(2)
    } finally {
      client.clear()
    }
  })

  it('disables mutation retries by default', () => {
    const client = createQueryClient()

    try {
      expect(client.getDefaultOptions().mutations?.retry).toBe(false)
    } finally {
      client.clear()
    }
  })
})
