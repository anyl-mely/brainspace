import { privateJson } from '../../middlewares/private-json.js'
import { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import { generatePreview } from './draft.js'
import { Router, type Response } from 'express'
import type { Database } from '../../database/client.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import {
  confirmPath,
  generatePath,
  idSchema,
  itemSchema,
  itemPatchSchema,
  orderSchema,
  pathSchema,
  pathPatchSchema,
  pathQuerySchema,
  topicSchema,
  topicQuerySchema,
} from './learning-path.schemas.js'
import { createLearningPathService } from './learning-path.service.js'

export function createLearningPathRouter(db: Database, verify: VerifySession, ai?: AiService) {
  const router = Router()
  const service = createLearningPathService(db)
  const actor = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  router.use(
    ['/learning-paths', '/learning-path-items', '/topics'],
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize('STUDENT', 'INSTRUCTOR'),
    (req, _res, next) => {
      if (
        req.method === 'POST' &&
        (req.is('application/json') === false ||
          (req.get('Content-Encoding') ?? 'identity').toLowerCase() !== 'identity')
      )
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Uncompressed JSON required.')
      next()
    },
    privateJson,
  )

  router.get('/learning-paths', async (req, res) => {
    send(res, {
      ...(await service.list(actor(res), pathQuerySchema.parse(req.query))),
      generationEnabled: !!ai,
    })
  })
  router.post('/learning-paths/generate', async (req, res) => {
    if (Object.keys(req.query).length)
      throw new AppError(400, 'VALIDATION_ERROR', 'Unexpected query.')
    const controller = new AbortController()
    const abort = () => controller.abort()
    res.once('close', abort)
    try {
      const result = await generatePreview(
        db,
        actor(res),
        generatePath.parse(req.body),
        controller.signal,
        ai,
      )
      if (!res.destroyed) send(res, result)
    } finally {
      res.off('close', abort)
    }
  })
  router.all('/learning-paths/generate', () => {
    throw new AppError(405, 'METHOD_NOT_ALLOWED', 'POST required.')
  })
  router.post('/learning-paths', async (req, res) => {
    if (req.body?.mode === 'ai') {
      if (Object.keys(req.query).length)
        throw new AppError(400, 'VALIDATION_ERROR', 'Unexpected query.')
      send(res, await service.confirm(actor(res), confirmPath.parse(req.body)), 201)
      return
    }
    send(res, await service.create(actor(res), pathSchema.parse(req.body)), 201)
  })
  router.get('/learning-paths/:id', async (req, res) => {
    send(res, await service.detail(actor(res), idSchema.parse(req.params.id)))
  })
  router.patch('/learning-paths/:id', async (req, res) => {
    send(
      res,
      await service.update(
        actor(res),
        idSchema.parse(req.params.id),
        pathPatchSchema.parse(req.body),
      ),
    )
  })
  router.delete('/learning-paths/:id', async (req, res) => {
    await service.remove(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  router.post('/learning-paths/:id/items', async (req, res) => {
    send(
      res,
      await service.addItem(actor(res), idSchema.parse(req.params.id), itemSchema.parse(req.body)),
      201,
    )
  })
  router.patch('/learning-path-items/:id', async (req, res) => {
    send(
      res,
      await service.updateItem(
        actor(res),
        idSchema.parse(req.params.id),
        itemPatchSchema.parse(req.body),
      ),
    )
  })
  router.delete('/learning-path-items/:id', async (req, res) => {
    await service.removeItem(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  router.patch('/learning-paths/:id/items/reorder', async (req, res) => {
    await service.reorder(
      actor(res),
      idSchema.parse(req.params.id),
      orderSchema.parse(req.body).orderedIds,
    )
    res.status(204).end()
  })
  router.get('/topics', async (req, res) => {
    send(res, await service.topics(actor(res), topicQuerySchema.parse(req.query)))
  })
  router.post('/topics', async (req, res) => {
    const topic = await service.topic(actor(res), topicSchema.parse(req.body).label)
    send(res, topic.data, topic.created ? 201 : 200)
  })
  return router
}
