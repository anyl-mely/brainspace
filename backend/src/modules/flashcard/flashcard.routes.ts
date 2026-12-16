import { Router, type Response } from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import { privateJson, privateJsonWithLimit } from '../../middlewares/private-json.js'
import type { AiService } from '../ai/index.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { roles } from '../library/library-db.js'
import { idSchema } from '../library/library.schemas.js'
import { flashcardService } from './flashcard.service.js'
import {
  createDeck,
  addCard,
  editCard,
  editDeck,
  listCards,
  listDecks,
  dueQuery,
  reviewCard,
  reviewStatus,
  generateDraft,
} from './flashcard.schemas.js'

export function createFlashcardRouter(
  db: Database,
  verify: VerifySession,
  secret: string,
  ai?: AiService,
  from?: Date,
  now = Date.now,
) {
  const router = Router()
  const service = flashcardService(db, secret, ai, from, now)
  const actor = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  const decks = '/flashcard-decks'
  const deck = decks + '/:id'
  const card = '/flashcards/:id'
  router.use(
    [decks, '/flashcards'],
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize(...roles),
    (req, _res, next) => {
      if (req.method !== 'GET') z.strictObject({}).parse(req.query)
      next()
    },
  )
  // Only the bulk endpoint needs room for 50 fully escaped Unicode cards.
  router.post(decks, privateJsonWithLimit('800kb'), async (req, res) =>
    send(res, await service.create(actor(res), createDeck.parse(req.body)), 201),
  )
  router.use([decks, '/flashcards'], privateJson, (req, _res, next) => {
    if (req.method === 'GET' || req.method === 'DELETE') z.undefined().parse(req.body)
    next()
  })
  router.get('/flashcards/due', async (req, res) =>
    send(res, await service.due(actor(res), dueQuery.parse(req.query))),
  )
  router.post('/flashcards/review-status', async (req, res) =>
    send(res, await service.status(actor(res), reviewStatus.parse(req.body))),
  )
  router.post(card + '/reviews', async (req, res) => {
    const { created, ...data } = await service.review(
      actor(res),
      idSchema.parse(req.params.id),
      reviewCard.parse(req.body),
    )
    send(res, data, created ? 201 : 200)
  })
  router.get(decks, async (req, res) =>
    send(res, await service.list(actor(res), listDecks.parse(req.query))),
  )
  router.get(deck, async (req, res) =>
    send(
      res,
      await service.detail(actor(res), idSchema.parse(req.params.id), listCards.parse(req.query)),
    ),
  )
  router.post(decks + '/generate', async (req, res) => {
    const controller = new AbortController()
    const abort = () => controller.abort()
    res.once('close', abort)
    try {
      const data = await service.generate(
        actor(res),
        generateDraft.parse(req.body),
        controller.signal,
      )
      if (!res.destroyed) send(res, data)
    } finally {
      res.off('close', abort)
    }
  })
  router.patch(deck, async (req, res) =>
    send(
      res,
      await service.rename(actor(res), idSchema.parse(req.params.id), editDeck.parse(req.body)),
    ),
  )
  router.delete(deck, async (req, res) => {
    await service.remove(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  router.post(deck + '/cards', async (req, res) =>
    send(
      res,
      await service.add(actor(res), idSchema.parse(req.params.id), addCard.parse(req.body)),
      201,
    ),
  )
  router.patch(card, async (req, res) =>
    send(
      res,
      await service.edit(actor(res), idSchema.parse(req.params.id), editCard.parse(req.body)),
    ),
  )
  router.delete(card, async (req, res) => {
    await service.removeCard(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  return router
}
