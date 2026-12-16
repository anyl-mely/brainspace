import { Router, type Response } from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import { privateJson } from '../../middlewares/private-json.js'
import type { AiService } from '../ai/index.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { roles } from '../library/library-db.js'
import { idSchema } from '../library/library.schemas.js'
import { ask, conversations, create, history, rename, source } from './tutor.schemas.js'
import { createTutorService } from './tutor.service.js'

export function createTutorRouter(
  db: Database,
  verify: VerifySession,
  ai?: AiService,
  from?: Date,
) {
  const router = Router()
  const tutor = createTutorService(db, ai, from)
  const actor = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  router.use(
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize(...roles),
    privateJson,
    (req, _res, next) => {
      if (req.method === 'GET' || req.method === 'DELETE') z.undefined().parse(req.body)
      next()
    },
  )
  router.get('/', async (req, res) =>
    send(res, await tutor.list(actor(res), conversations.parse(req.query))),
  )
  router.get('/:id/messages', async (req, res) =>
    send(
      res,
      await tutor.messages(actor(res), idSchema.parse(req.params.id), history.parse(req.query)),
    ),
  )
  router.use((req, _res, next) => {
    z.strictObject({}).parse(req.query)
    next()
  })
  router.get('/:id/messages/:messageId/sources/:position', async (req, res) => {
    const { id, messageId, position } = source.parse(req.params)
    send(res, await tutor.open(actor(res), id, messageId, position))
  })
  router.post('/', async (req, res) =>
    send(res, await tutor.create(actor(res), create.parse(req.body)), 201),
  )
  router.get('/:id', async (req, res) =>
    send(res, await tutor.get(actor(res), idSchema.parse(req.params.id))),
  )
  router.patch('/:id', async (req, res) =>
    send(
      res,
      await tutor.rename(actor(res), idSchema.parse(req.params.id), rename.parse(req.body).title),
    ),
  )
  router.delete('/:id', async (req, res) => {
    await tutor.remove(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  router.post('/:id/messages', async (req, res) =>
    send(
      res,
      await tutor.send(actor(res), idSchema.parse(req.params.id), ask.parse(req.body)),
      201,
    ),
  )
  return router
}
