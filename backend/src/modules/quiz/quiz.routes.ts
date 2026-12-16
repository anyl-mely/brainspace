import { Router, type Response } from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import { privateJson, privateJsonWithLimit } from '../../middlewares/private-json.js'
import { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { roles } from '../library/library-db.js'
import { idSchema } from '../library/library.schemas.js'
import { createQuiz, editQuiz, generateDraft, listQuizzes } from './quiz.schemas.js'
import { quizService } from './quiz.service.js'

export function createQuizRouter(
  db: Database,
  verify: VerifySession,
  secret: string,
  ai?: AiService,
  from?: Date,
) {
  const router = Router()
  const service = quizService(db, secret, ai, from)
  const actor = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  // 20 x (500 + 4 x 300 + 2000 + 150) UTF-16 units at six bytes per escape + metadata.
  const bulk = privateJsonWithLimit('480kb')
  router.use(
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize(...roles),
    (req, _res, next) => {
      if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method))
        throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Unsupported method.')
      if (req.originalUrl.length > 4096)
        throw new AppError(400, 'VALIDATION_ERROR', 'Query too long.')
      if (req.method !== 'GET' || req.path !== '/') z.strictObject({}).parse(req.query)
      if (
        (req.method === 'GET' || req.method === 'DELETE') &&
        (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0)
      )
        throw new AppError(400, 'VALIDATION_ERROR', 'Unexpected body.')
      next()
    },
  )
  router.get('/', async (req, res) =>
    send(res, await service.list(actor(res), listQuizzes.parse(req.query))),
  )
  router.post('/', bulk, async (req, res) =>
    send(res, await service.create(actor(res), createQuiz.parse(req.body)), 201),
  )
  router.post('/generate', privateJson, async (req, res) => {
    const controller = new AbortController()
    const abort = () => controller.abort()
    res.once('close', abort)
    try {
      const result = await service.generate(
        actor(res),
        generateDraft.parse(req.body),
        controller.signal,
      )
      if (!res.destroyed) send(res, result)
    } finally {
      res.off('close', abort)
    }
  })
  router.all('/generate', () => {
    throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Unsupported method.')
  })
  router.get('/:id', async (req, res) =>
    send(res, await service.detail(actor(res), idSchema.parse(req.params.id))),
  )
  router.patch('/:id', bulk, async (req, res) =>
    send(
      res,
      await service.edit(actor(res), idSchema.parse(req.params.id), editQuiz.parse(req.body)),
    ),
  )
  router.delete('/:id', async (req, res) => {
    await service.remove(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  return router
}
