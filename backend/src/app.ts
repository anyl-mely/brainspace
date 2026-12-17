import { createAuthRouter } from './modules/auth/auth.routes.js'
import type { VerifySession } from './modules/auth/auth.middleware.js'
import express, { type Router } from 'express'
import cors from 'cors'
import helmet from 'helmet'

import type { AppConfig } from './config/env.js'

import { requestId } from './middlewares/request-id.js'
import { requestLogger } from './middlewares/request-logger.js'
import { errorHandler } from './middlewares/error-handler.js'

import { AppError } from './shared/app-error.js'
import { apiRouter } from './routes.js'

export interface AppDependencies {
  verifySession?: VerifySession
  applicationRouter?: Router
  accountRouter?: Router
  courseRouter?: Router
  learningPathRouter?: Router
  libraryRouter?: Router
  notesRouter?: Router
  tutorRouter?: Router
  flashcardRouter?: Router
  quizRouter?: Router
  attemptRouter?: Router
  analyticsRouter?: Router
  checkDatabase?: () => Promise<boolean>
}

export function createApp(config: AppConfig, dependencies: AppDependencies = {}) {
  const app = express()

  app.disable('x-powered-by')

  app.use(requestId)

  if (config.nodeEnv !== 'test') {
    app.use(requestLogger)
  }

  app.use(helmet())
  app.use(
    [
      '/api/v1/instructor-applications',
      '/api/v1/admin/instructor-applications',
      '/api/v1/learning-paths',
      '/api/v1/analytics',
      '/api/v1/quiz-attempts',
      '/api/v1/quizzes',
    ],
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
  )

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.clientOrigins.includes(origin)) {
          callback(null, true)
          return
        }

        callback(new AppError(403, 'FORBIDDEN', 'Origin is not allowed.'))
      },

      credentials: true,

      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],

      allowedHeaders: ['Authorization', 'Content-Type'],

      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    }),
  )

  if (dependencies.applicationRouter) app.use('/api/v1', dependencies.applicationRouter)
  if (dependencies.learningPathRouter) app.use('/api/v1', dependencies.learningPathRouter)
  // Notes validates the original UTF-8 bytes before decoding JSON.
  if (dependencies.notesRouter) app.use('/api/v1/notes', dependencies.notesRouter)
  if (dependencies.tutorRouter) app.use('/api/v1/conversations', dependencies.tutorRouter)
  if (dependencies.analyticsRouter) app.use('/api/v1/analytics', dependencies.analyticsRouter)
  if (dependencies.attemptRouter) app.use('/api/v1/quiz-attempts', dependencies.attemptRouter)
  if (dependencies.quizRouter) app.use('/api/v1/quizzes', dependencies.quizRouter)
  if (dependencies.flashcardRouter) app.use('/api/v1', dependencies.flashcardRouter)
  app.use(
    express.json({
      limit: '100kb',
      strict: true,
    }),
  )

  app.get('/api/v1/ready', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    const ready = await dependencies.checkDatabase?.().catch(() => false)
    if (!ready) throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Database is not ready.')
    res.json({ success: true, data: { status: 'ready' } })
  })
  app.use('/api/v1/auth', createAuthRouter(dependencies.verifySession ?? (async () => null)))
  if (dependencies.accountRouter) app.use('/api/v1', dependencies.accountRouter)
  if (dependencies.courseRouter) app.use('/api/v1', dependencies.courseRouter)
  if (dependencies.libraryRouter) app.use('/api/v1', dependencies.libraryRouter)
  app.use('/api/v1', apiRouter)

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Resource not found.'))
  })

  app.use(errorHandler)

  return app
}
