import { Router, type RequestHandler, type Response } from 'express'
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
import { historyQuery, startInput, submitInput } from './attempt.schemas.js'
import { attemptService } from './attempt.service.js'

const actor = (res: Response) => res.locals.auth as AuthIdentity
const send = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data })

function unsupported(): never {
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Unsupported method.')
}
const jsonOnly: RequestHandler = (req, _res, next) => {
  if (req.is('application/json') === false)
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'JSON required.')
  next()
}
const identityEncoding: RequestHandler = (req, _res, next) => {
  if ((req.get('Content-Encoding') ?? 'identity').toLowerCase() !== 'identity')
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Uncompressed JSON required.')
  next()
}
function privateRouter(verify: VerifySession) {
  const router = Router()
  router.use(
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize(...roles),
    (req, _res, next) => {
      if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method)) unsupported()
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

  return router
}
export function createAttemptRouter(db: Database, verify: VerifySession) {
  const router = privateRouter(verify)
  const attempts = attemptService(db)
  router.get('/', async (req, res) =>
    send(res, await attempts.history(actor(res), historyQuery.parse(req.query))),
  )
  router.all('/', unsupported)
  router.post('/:id/retry', identityEncoding, jsonOnly, privateJson, async (req, res) =>
    send(
      res,
      await attempts.retry(
        actor(res),
        idSchema.parse(req.params.id),
        startInput.parse(req.body).requestKey,
      ),
      201,
    ),
  )
  router.all('/:id/retry', unsupported)
  router.get('/:id', async (req, res) =>
    send(res, await attempts.get(actor(res), idSchema.parse(req.params.id))),
  )
  router.all('/:id', unsupported)
  router.post('/:id/submit', jsonOnly, privateJson, async (req, res) =>
    send(
      res,
      await attempts.submit(actor(res), idSchema.parse(req.params.id), submitInput.parse(req.body)),
    ),
  )
  router.all('/:id/submit', unsupported)
  return router
}
export function createQuizRouter(
  db: Database,
  verify: VerifySession,
  secret: string,
  ai?: AiService,
  from?: Date,
) {
  const router = privateRouter(verify)
  const service = quizService(db, secret, ai, from)
  // 20 x (500 + 4 x 300 + 2000 + 150) UTF-16 units at six bytes per escape + metadata.
  const bulk = privateJsonWithLimit('480kb')

  const attempts = attemptService(db)
  router.post('/:id/attempts', jsonOnly, privateJson, async (req, res) =>
    send(
      res,
      await attempts.start(
        actor(res),
        idSchema.parse(req.params.id),
        startInput.parse(req.body).requestKey,
      ),
      201,
    ),
  )
  router.all('/:id/attempts', unsupported)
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
  router.all('/generate', unsupported)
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
