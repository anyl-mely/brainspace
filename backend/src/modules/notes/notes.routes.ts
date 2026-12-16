import { privateJson } from '../../middlewares/private-json.js'
import { Router, type Response } from 'express'
import type { Database } from '../../database/client.js'

import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { roles } from '../library/library-db.js'
import { createNote, noteId, notesQuery, patchNote } from './notes.schemas.js'
import { createNotesService } from './notes.service.js'

export function createNotesRouter(db: Database, verify: VerifySession) {
  const router = Router()
  const notes = createNotesService(db)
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
  )

  router.use(privateJson)
  router.get('/', async (req, res) =>
    send(res, await notes.list(actor(res), notesQuery.parse(req.query))),
  )
  router.post('/', async (req, res) =>
    send(res, await notes.create(actor(res), createNote.parse(req.body)), 201),
  )
  router.get('/:id', async (req, res) =>
    send(res, await notes.get(actor(res), noteId.parse(req.params.id))),
  )
  router.patch('/:id', async (req, res) =>
    send(
      res,
      await notes.update(actor(res), noteId.parse(req.params.id), patchNote.parse(req.body)),
    ),
  )
  router.delete('/:id', async (req, res) => {
    await notes.remove(actor(res), noteId.parse(req.params.id))
    res.status(204).end()
  })
  return router
}
