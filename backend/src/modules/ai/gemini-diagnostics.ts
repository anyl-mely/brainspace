import { ApiError } from '@google/genai'
import type { AiOperation } from './ai-usage.service.js'

const rpcStatuses = [
  'INVALID_ARGUMENT',
  'FAILED_PRECONDITION',
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'RESOURCE_EXHAUSTED',
  'INTERNAL',
  'UNAVAILABLE',
  'DEADLINE_EXCEEDED',
] as const

// The SDK puts the entire Google error response in ApiError.message. Only emit
// fixed labels, never the message, field paths, response details or exception.
function classify(error: unknown, aborted: boolean) {
  if (aborted) return { hint: 'ABORTED' }
  if (error instanceof SyntaxError) return { hint: 'INVALID_JSON' }
  if (!(error instanceof ApiError)) {
    const cause = error instanceof Error ? error.cause : null
    const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null
    const network = [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'ENOTFOUND',
      'EAI_AGAIN',
      'UND_ERR_CONNECT_TIMEOUT',
    ]
    return { hint: network.find((item) => item === code) ?? 'TRANSPORT_OR_SDK' }
  }
  try {
    const body = JSON.parse(error.message)?.error
    const rpcStatus = rpcStatuses.find((status) => status === body?.status) ?? 'UNKNOWN'
    const message = typeof body?.message === 'string' ? body.message : ''
    if (error.status === 400) {
      const keyword = [
        'maxLength',
        'minLength',
        'additionalProperties',
        'maxItems',
        'minItems',
        'pattern',
      ].find((name) => new RegExp('\\b' + name + '\\b', 'i').test(message))
      if (/too many states|too complex|schema complexity|nesting depth/i.test(message))
        return { rpcStatus, hint: 'SCHEMA_COMPLEXITY', keyword }
      if (keyword || /schema|response[_ ]?mime[_ ]?type/i.test(message))
        return { rpcStatus, hint: 'SCHEMA_OR_FORMAT', keyword }
    }
    if (/high demand|overloaded|capacity/i.test(message)) return { rpcStatus, hint: 'CAPACITY' }
    if (/billing|free tier/i.test(message)) return { rpcStatus, hint: 'TIER_OR_BILLING' }
    if (/api key/i.test(message)) return { rpcStatus, hint: 'AUTHENTICATION' }
    return { rpcStatus, hint: 'HTTP_ERROR' }
  } catch {
    return { hint: 'HTTP_ERROR' }
  }
}

export function reportGeminiFailure(
  operation: AiOperation,
  httpStatus: number | null,
  error: unknown,
  signal: AbortSignal,
) {
  console.warn(
    JSON.stringify({
      event: 'gemini_upstream_failure',
      operation,
      httpStatus,
      ...classify(error, signal.aborted),
    }),
  )
}

export function reportIncompleteGeneration(
  operation: Extract<AiOperation, 'GENERATE_STRUCTURED' | 'GENERATE_TEXT'>,
  finishReason: unknown,
) {
  const finish =
    [
      'STOP',
      'MAX_TOKENS',
      'SAFETY',
      'RECITATION',
      'BLOCKLIST',
      'PROHIBITED_CONTENT',
      'CONTINUATION',
    ].find((name) => name === finishReason) ?? 'OTHER_OR_MISSING'
  console.warn(
    JSON.stringify({ event: 'ai_response_rejected', operation, stage: 'CANDIDATE', finish }),
  )
}
