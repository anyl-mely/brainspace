import { performance } from 'node:perf_hooks'
import type { RequestHandler } from 'express'

export const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = performance.now()

  res.once('finish', () => {
    console.info(
      JSON.stringify({
        requestId: res.get('X-Request-Id'),
        method: req.method,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      }),
    )
  })

  next()
}
