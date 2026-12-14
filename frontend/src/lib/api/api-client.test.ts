import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { apiRequest } from './api-client'

const dataSchema = z.object({
  id: z.string(),
})

describe('apiRequest', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it.each([
    [true, '127.0.0.1', 'localhost', '127.0.0.1'],
    [true, 'localhost', '127.0.0.1', 'localhost'],
    [true, 'localhost', 'api.example.test', 'api.example.test'],
    [true, 'example.test', 'localhost', 'localhost'],
    [false, '127.0.0.1', 'localhost', 'localhost'],
  ] as const)('resolves API host for dev=%s, page=%s, API=%s', async (dev, page, api, expected) => {
    vi.stubEnv('DEV', dev)
    vi.stubEnv('VITE_API_BASE_URL', `http://${api}:3100/api/v1`)
    vi.stubGlobal('window', { location: new URL(`http://${page}:5173`) })
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ success: true, data: null }))
    vi.stubGlobal('fetch', fetchMock)
    await apiRequest('/auth/refresh', z.null(), { method: 'POST', credentials: 'include' })
    expect(fetchMock).toHaveBeenCalledWith(
      `http://${expected}:3100/api/v1/auth/refresh`,
      expect.objectContaining({ credentials: 'include' }),
    )
  })

  it('returns validated success data', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json({
        success: true,
        data: { id: 'demo-id' },
      }),
    )

    vi.stubGlobal('fetch', fetchMock)

    const result = await apiRequest('/courses', dataSchema)

    expect(result).toEqual({ id: 'demo-id' })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/courses',
      expect.objectContaining({
        credentials: 'omit',
      }),
    )
  })

  it('handles a structured HTTP error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          {
            success: false,
            error: {
              code: 'UNAUTHORIZED',
              message: 'Authentication required',
              requestId: 'test-request-id',
            },
          },
          { status: 401 },
        ),
      ),
    )

    await expect(apiRequest('/users/me', dataSchema)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
      requestId: 'test-request-id',
    })
  })

  it('handles HTTP 204 without a response body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))

    await expect(
      apiRequest('/notes/demo-id', z.undefined(), {
        method: 'DELETE',
      }),
    ).resolves.toBeUndefined()
  })

  it('rejects invalid response data', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          success: true,
          data: { id: 123 },
        }),
      ),
    )

    await expect(apiRequest('/courses', dataSchema)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    })
  })

  it('normalizes network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(apiRequest('/health', z.json())).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
    })
  })

  it('rejects paths outside the API base', async () => {
    const fetchMock = vi.fn()

    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/../../private', dataSchema)).rejects.toMatchObject({
      code: 'CONFIG_ERROR',
    })

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
