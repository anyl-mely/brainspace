import { Router, type Response } from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { privateJsonWithLimit } from '../../middlewares/private-json.js'
import { AppError } from '../../shared/app-error.js'
import { rateLimit } from '../account/account.routes.js'
import { authenticate, authorize, type VerifySession } from '../auth/auth.middleware.js'
import { createApplicationService, type Actor } from './service.js'
import { createEvidenceService } from './evidence.js'
import { uploadInput } from './upload.js'
import {
  uuid,
  createInput,
  pageInput,
  queueInput,
  patchInput,
  decisionInput,
  submitInput,
  withdrawInput,
  removeInput,
} from './schemas.js'

const empty = z.strictObject({})
const send = (res: Response, data: unknown, status = 200) =>
  res.status(status).json({ success: true, data })
const actor = (res: Response) => res.locals.auth as Actor
function cancellation(res: Response) {
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  return controller.signal
}
export function createApplicationRouter(
  db: Database,
  verify: VerifySession,
  storage: ObjectStorage,
  clock = Date.now,
) {
  const router = Router(),
    service = createApplicationService(db, clock),
    evidence = createEvidenceService(db, storage, clock)
  const student = authorize('STUDENT')
  const root = '/instructor-applications',
    admin = '/admin' + root
  const uploads = new Set<string>()
  const json = privateJsonWithLimit('40kb')
  const auth = authenticate(verify),
    limit = rateLimit(180)
  router.use(admin, auth, authorize('ADMIN'), limit)
  router.use(root, auth, authorize('STUDENT', 'INSTRUCTOR'), limit)
  router.use([root, admin], (req, res, next) => {
    if (
      ['GET', 'HEAD', 'DELETE'].includes(req.method) &&
      (req.get('Transfer-Encoding') || Number(req.get('Content-Length') ?? 0) !== 0)
    )
      throw new AppError(400, 'INVALID_REQUEST', 'Unexpected request body.')
    if (req.method === 'POST' && /^\/[\da-f-]+\/evidence\/?$/i.test(req.path)) return next()
    if (req.method === 'POST' || req.method === 'PATCH') {
      if (
        !req.is('application/json') ||
        (req.get('Content-Encoding') ?? 'identity').toLowerCase() !== 'identity'
      )
        throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'JSON required.')
      empty.parse(req.query)
      return json(req, res, next)
    }
    next()
  })
  for (const path of [root, admin]) {
    router.get(path, async (req, res) => {
      send(
        res,
        await service.list(actor(res), (path === admin ? queueInput : pageInput).parse(req.query)),
      )
    })
    router.get(path + '/:id', async (req, res) => {
      empty.parse(req.query)
      send(res, await service.get(actor(res), uuid.parse(req.params.id)))
    })
    router.get(path + '/:id/evidence/:file/content', async (req, res) => {
      empty.parse(req.query)
      const file = uuid.parse(req.params.file)
      const data = await evidence.read(
        actor(res),
        uuid.parse(req.params.id),
        file,
        cancellation(res),
      )
      const ext =
        data.mimeType === 'application/pdf' ? 'pdf' : data.mimeType === 'image/jpeg' ? 'jpg' : 'png'
      res.set({
        'Content-Type': data.mimeType,
        'Content-Disposition': 'attachment; filename="evidence-' + file + '.' + ext + '"',
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(data.bytes.length),
      })
      res.end(data.bytes)
    })
  }
  router.post(root, student, async (req, res) => {
    send(res, await service.create(actor(res), createInput.parse(req.body)), 201)
  })
  router.patch(root + '/:id', student, async (req, res) => {
    send(res, await service.edit(actor(res), uuid.parse(req.params.id), patchInput.parse(req.body)))
  })
  router.post(root + '/:id/submit', student, async (req, res) => {
    send(
      res,
      await service.transition(
        actor(res),
        uuid.parse(req.params.id),
        submitInput.parse(req.body).expectedVersion,
        'PENDING',
      ),
    )
  })
  router.post(root + '/:id/withdraw', student, async (req, res) => {
    send(
      res,
      await service.transition(
        actor(res),
        uuid.parse(req.params.id),
        withdrawInput.parse(req.body).expectedVersion,
        'WITHDRAWN',
      ),
    )
  })
  router.post(admin + '/:id/decision', authorize('ADMIN'), async (req, res) => {
    send(
      res,
      await service.decide(actor(res), uuid.parse(req.params.id), decisionInput.parse(req.body)),
    )
  })
  router.get(root + '/:id/evidence/:file', async (req, res) => {
    empty.parse(req.query)
    send(
      res,
      await evidence.get(actor(res), uuid.parse(req.params.id), uuid.parse(req.params.file)),
    )
  })
  router.post(root + '/:id/evidence', student, rateLimit(20), async (req, res) => {
    const who = actor(res),
      id = uuid.parse(req.params.id)
    empty.parse(req.query)
    if (uploads.size >= 2 || uploads.has(who.id))
      throw new AppError(429, 'RATE_LIMITED', 'Upload already in progress.')
    uploads.add(who.id)
    const signal = cancellation(res)
    try {
      await service.get(who, id)
      const input = await uploadInput(req)
      const file = await evidence.upload(who, id, input, signal)
      if (!res.destroyed) send(res, file, 201)
    } finally {
      uploads.delete(who.id)
    }
  })
  router.delete(root + '/:id/evidence/:file', student, async (req, res) => {
    await evidence.remove(
      actor(res),
      uuid.parse(req.params.id),
      uuid.parse(req.params.file),
      removeInput.parse(req.query).expectedVersion,
    )
    res.status(204).end()
  })
  return router
}
