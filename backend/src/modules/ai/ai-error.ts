import { AppError } from '../../shared/app-error.js'

const errors = {
  QUOTA_EXCEEDED: [429, 'AI_QUOTA_EXCEEDED', 'Daily AI request limit reached.'],
  CONCURRENCY_LIMIT: [429, 'RATE_LIMITED', 'Too many simultaneous AI requests.'],
  DUPLICATE_REQUEST: [409, 'CONFLICT', 'AI request already reserved.'],
  RESERVATION_EXPIRED: [409, 'INVALID_STATE', 'AI reservation expired.'],
  PROVIDER_RATE_LIMITED: [429, 'RATE_LIMITED', 'AI provider rate limit reached.'],
  PROVIDER_TIMEOUT: [504, 'UPSTREAM_TIMEOUT', 'AI provider timed out.'],
  PROVIDER_UNAVAILABLE: [503, 'SERVICE_UNAVAILABLE', 'AI provider unavailable.'],
  INVALID_PROVIDER_RESPONSE: [502, 'AI_INVALID_RESPONSE', 'Invalid AI provider response.'],
  INVALID_STRUCTURED_OUTPUT: [502, 'AI_INVALID_RESPONSE', 'Invalid structured AI output.'],
  AI_CONFIGURATION_ERROR: [500, 'INTERNAL_ERROR', 'AI service configuration unavailable.'],
  INVALID_INPUT: [400, 'VALIDATION_ERROR', 'Invalid AI input.'],
  USAGE_UNAVAILABLE: [503, 'SERVICE_UNAVAILABLE', 'AI usage service unavailable.'],
} as const

export class AiError extends AppError {
  constructor(readonly reason: keyof typeof errors) {
    const [status, code, message] = errors[reason]
    super(status, code, message)
  }
}
