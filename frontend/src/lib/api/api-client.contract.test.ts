import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { apiRequest } from './api-client'

const dataSchema = z.object({
  id: z.string(),
})

describe('API client contract', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('serializes JSON request bodies', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        success: true,
        data: { id: 'test-id' },
      }),
    )

    vi.stubGlobal('fetch', fetchMock)

    await apiRequest('/learning-paths', dataSchema, {
      method: 'POST',
      json: { title: 'Learn ReactJS' },
    })

    const init = fetchMock.mock.calls[0]?.[1]
    const headers = new Headers(init?.headers)

    expect(init?.method).toBe('POST')

    expect(headers.get('Content-Type')).toBe('application/json')

    expect(init?.body).toBe(JSON.stringify({ title: 'Learn ReactJS' }))
  })

  it('preserves multipart FormData', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        success: true,
        data: { id: 'document-id' },
      }),
    )

    vi.stubGlobal('fetch', fetchMock)

    const formData = new FormData()

    formData.append(
      'file',
      new Blob(['React learning notes'], {
        type: 'text/plain',
      }),
      'notes.txt',
    )

    await apiRequest('/documents', dataSchema, {
      method: 'POST',
      body: formData,
    })

    const init = fetchMock.mock.calls[0]?.[1]
    const headers = new Headers(init?.headers)

    expect(init?.body).toBe(formData)
    expect(headers.has('Content-Type')).toBe(false)
  })

  it('handles non-JSON HTTP errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('Bad Gateway', {
          status: 502,
        }),
      ),
    )

    await expect(apiRequest('/health', z.json())).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      status: 502,
    })
  })

  it('rejects malformed JSON success responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('Invalid JSON', {
          status: 200,
        }),
      ),
    )

    await expect(apiRequest('/health', z.json())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 200,
    })
  })

  it('preserves request cancellation errors', async () => {
    const controller = new AbortController()

    const abortError = new DOMException('Request aborted', 'AbortError')

    controller.abort()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError))

    await expect(
      apiRequest('/health', z.json(), {
        signal: controller.signal,
      }),
    ).rejects.toBe(abortError)
  })
})
