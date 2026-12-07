type ApiErrorOptions = {
  code: string
  status?: number
  details?: unknown
  requestId?: string | undefined
}

export class ApiError extends Error {
  readonly code: string
  readonly status: number | null
  readonly details: unknown
  readonly requestId: string | undefined

  constructor(message: string, options: ApiErrorOptions) {
    super(message)

    this.name = 'ApiError'
    this.code = options.code
    this.status = options.status ?? null
    this.details = options.details
    this.requestId = options.requestId
  }
}
