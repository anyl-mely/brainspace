import { isUtf8 } from 'node:buffer'
import { json, type RequestHandler } from 'express'
import { AppError } from '../shared/app-error.js'

// Validate bytes before JSON decoding can silently replace malformed UTF-8.
export function privateJsonWithLimit(limit: string): RequestHandler {
  const parse = json({
    limit,
    strict: true,
    verify(_req, _res, buffer, encoding) {
      if (encoding !== 'utf-8' || !isUtf8(buffer)) throw new Error('Invalid UTF-8.')
    },
  })
  return (req, res, next) =>
    parse(req, res, (error?: unknown) => {
      if (
        error &&
        typeof error === 'object' &&
        'type' in error &&
        error.type === 'entity.verify.failed'
      )
        return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid UTF-8.'))
      next(error)
    })
}
export const privateJson = privateJsonWithLimit('100kb')
