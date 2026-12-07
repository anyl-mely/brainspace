export type EmbeddingErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_RESPONSE'
  | 'PROVIDER_AUTH_ERROR'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_ERROR'

export class EmbeddingError extends Error {
  constructor(
    public readonly code: EmbeddingErrorCode,
    message: string,
    public readonly status?: number,
  ) {
    super(message)

    this.name = 'EmbeddingError'
  }
}

export function classifyProviderError(error: unknown): EmbeddingError {
  const status =
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number'
      ? error.status
      : undefined

  const name = error instanceof Error ? error.name : ''

  if (status === 401 || status === 403) {
    return new EmbeddingError(
      'PROVIDER_AUTH_ERROR',
      'Embedding provider authentication failed.',
      status,
    )
  }

  if (status === 429) {
    return new EmbeddingError(
      'PROVIDER_RATE_LIMIT',
      'Embedding provider quota or rate limit exceeded.',
      status,
    )
  }

  if (status === 408 || status === 504 || name === 'TimeoutError' || name === 'AbortError') {
    return new EmbeddingError(
      'PROVIDER_TIMEOUT',
      'Embedding provider request timed out or was aborted.',
      status,
    )
  }

  if (status !== undefined && status >= 500) {
    return new EmbeddingError(
      'PROVIDER_UNAVAILABLE',
      'Embedding provider is temporarily unavailable.',
      status,
    )
  }

  return new EmbeddingError('PROVIDER_ERROR', 'Embedding provider request failed.', status)
}
