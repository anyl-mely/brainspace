import type { ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'

import { AppError } from '../shared/app-error.js'

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error)
    return
  }

  const requestId = res.get('X-Request-Id')

  let status = 500
  let code = 'INTERNAL_ERROR'
  let message = 'An unexpected error occurred.'
  let details: unknown

  if (error instanceof AppError) {
    status = error.status
    code = error.code
    message = error.message
  } else if (error instanceof ZodError) {
    status = 400
    code = 'VALIDATION_ERROR'
    message = 'Invalid input.'

    details = error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: 'Invalid field value.',
    }))
  } else if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.parse.failed') {
      status = 400
      code = 'VALIDATION_ERROR'
      message = 'Invalid JSON body.'
    } else if (error.type === 'entity.too.large') {
      status = 413
      code = 'PAYLOAD_TOO_LARGE'
      message = 'Request body is too large.'
    } else if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') {
      status = 415
      code = 'UNSUPPORTED_MEDIA_TYPE'
      message = 'Unsupported request encoding.'
    }
  }

  res.status(status).json({
    success: false,
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      requestId,
    },
  })
}
