import { z } from 'zod'

import { getApiBaseUrl } from '../env'
import { ApiError } from './api-error'

const apiFailureSchema = z.object({
  success: z.literal(false),
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string().optional(),
  }),
})

type ApiRequestOptions = RequestInit & {
  json?: unknown
  binary?: boolean
}

function resolveApiUrl(path: string): string {
  try {
    const base = new URL(getApiBaseUrl())

    if (!path.startsWith('/') || path.startsWith('//')) {
      throw new Error('Invalid API path')
    }

    const url = new URL(`${base.href}${path}`)

    if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname}/`) || url.hash) {
      throw new Error('Invalid API path')
    }

    return url.href
  } catch {
    throw new ApiError('Invalid API configuration or path', {
      code: 'CONFIG_ERROR',
    })
  }
}

export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  options: ApiRequestOptions = {},
): Promise<T> {
  const url = resolveApiUrl(path)

  const { json, binary, ...init } = options
  const headers = new Headers(init.headers)

  headers.set(
    'Accept',
    binary
      ? 'application/pdf, image/jpeg, image/png, text/plain, application/json'
      : 'application/json',
  )

  let body = init.body

  if (json !== undefined) {
    if (body != null) {
      throw new ApiError('Specify either json or body', {
        code: 'INVALID_REQUEST',
      })
    }

    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(json)
  }

  let response: Response
  let text: string

  try {
    response = await fetch(url, {
      ...init,
      headers,
      body: body ?? null,
      credentials: init.credentials ?? 'omit',
      redirect: 'error',
    })

    if (binary && response.ok && response.status === 200) {
      const result = schema.safeParse(await response.blob())
      if (result.success) return result.data
      throw new ApiError('Invalid download', { code: 'INVALID_RESPONSE', status: response.status })
    }
    text = await response.text()
  } catch (error) {
    if (error instanceof ApiError || init.signal?.aborted) {
      throw error
    }

    throw new ApiError('Unable to connect to the API', {
      code: 'NETWORK_ERROR',
    })
  }

  // HTTP 204 has no response body.
  if (response.status === 204) {
    const result = schema.safeParse(undefined)

    if (result.success) {
      return result.data
    }

    throw new ApiError('Unexpected empty response', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    })
  }

  let payload: unknown

  try {
    payload = JSON.parse(text)
  } catch {
    payload = undefined
  }

  // Handle non-success HTTP status codes.
  if (!response.ok) {
    const failure = apiFailureSchema.safeParse(payload)

    if (failure.success) {
      throw new ApiError(failure.data.error.message, {
        ...failure.data.error,
        status: response.status,
      })
    }

    throw new ApiError(`HTTP ${response.status}`, {
      code: 'HTTP_ERROR',
      status: response.status,
    })
  }

  // Validate the success response envelope and data.
  const successSchema = z.object({
    success: z.literal(true),
    data: schema,
  })

  const result = successSchema.safeParse(payload)

  if (!result.success) {
    throw new ApiError('Invalid API response format', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    })
  }

  return result.data.data
}
