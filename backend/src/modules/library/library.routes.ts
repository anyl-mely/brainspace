import { Router, type Response } from 'express'
import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { AppError } from '../../shared/app-error.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { roles } from './library-db.js'
import { createLibraryService } from './library.service.js'
import { createDocumentIndexer } from './document-indexer.js'
import {
  documentQuery,
  documentPatch,
  idSchema,
  indexRequest,
  retryRequest,
  tagBody,
  tagQuery,
  grantBody,
} from './library.schemas.js'
import { readUpload } from './upload.js'
import { deleteDocument } from './document-cleanup.js'
import { createDownload } from './download.js'

export function createLibraryRouter(
  db: Database,
  verify: VerifySession,
  storage: ObjectStorage,
  now = Date.now,
  indexer = createDocumentIndexer(db),
) {
  const router = Router()
  const service = createLibraryService(db, storage, indexer)
  const download = createDownload(db, storage, now)
  const actor = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  router.use(
    ['/documents', '/tags'],
    (_req, res, next) => {
      res.set('Cache-Control', 'private, no-store')
      next()
    },
    authenticate(verify),
    authorize(...roles),
  )
  let uploads = 0
  let downloads = 0
  function busy(res: Response): never {
    res.set('Retry-After', '5')
    throw new AppError(429, 'RATE_LIMITED', 'Transfer slots busy. Retry later.')
  }
  router.get('/documents', async (req, res) =>
    send(res, await service.list(actor(res), documentQuery.parse(req.query))),
  )
  router.post('/documents', async (req, res) => {
    if (uploads >= 2) busy(res)
    uploads++
    try {
      const file = await readUpload(req)
      send(res, await service.upload(actor(res), file), 201)
    } finally {
      uploads--
    }
  })
  router.get('/documents/:id', async (req, res) =>
    send(res, await service.get(actor(res), idSchema.parse(req.params.id))),
  )
  router.post('/documents/:id/index', async (req, res) => {
    const { expectedUpdatedAt } = indexRequest.parse(req.body)
    retryRequest.parse(req.query)
    try {
      send(
        res,
        await indexer.start(actor(res), idSchema.parse(req.params.id), expectedUpdatedAt),
        202,
      )
    } catch (error) {
      if (error instanceof AppError && error.status === 429) res.set('Retry-After', '5')
      throw error
    }
  })
  router.post('/documents/:id/retry', async (req, res) => {
    if (
      req.body === undefined &&
      (req.get('transfer-encoding') || Number(req.get('content-length')) > 0)
    )
      throw new AppError(400, 'VALIDATION_ERROR', 'Expected an empty request.')
    retryRequest.parse(req.body)
    retryRequest.parse(req.query)
    send(res, await service.retry(actor(res), idSchema.parse(req.params.id)), 202)
  })
  router.patch('/documents/:id', async (req, res) =>
    send(
      res,
      await service.update(
        actor(res),
        idSchema.parse(req.params.id),
        documentPatch.parse(req.body),
      ),
    ),
  )
  router.delete('/documents/:id', async (req, res) => {
    await deleteDocument(db, storage, actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  router.get('/documents/:id/download', async (req, res) =>
    send(res, await download.issue(actor(res), idSchema.parse(req.params.id))),
  )
  router.post('/documents/:id/content', async (req, res) => {
    const id = idSchema.parse(req.params.id)
    if (downloads >= 4) busy(res)
    downloads++
    res.once('close', () => {
      downloads--
    })
    const { bytes, mimeType } = await download.deliver(
      actor(res),
      id,
      grantBody.parse(req.body).grant,
    )
    const name = 'document-' + id + (mimeType === 'application/pdf' ? '.pdf' : '.txt')
    res
      .set({
        'Content-Disposition': 'attachment; filename="' + name + '"',
        'Content-Type': mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': String(bytes.length),
      })
      .end(bytes)
  })
  router.get('/tags', async (req, res) =>
    send(res, await service.tags(actor(res), tagQuery.parse(req.query))),
  )
  router.post('/tags', async (req, res) =>
    send(res, await service.saveTag(actor(res), tagBody.parse(req.body).name), 201),
  )
  router.patch('/tags/:id', async (req, res) =>
    send(
      res,
      await service.saveTag(
        actor(res),
        tagBody.parse(req.body).name,
        idSchema.parse(req.params.id),
      ),
    ),
  )
  router.delete('/tags/:id', async (req, res) => {
    await service.deleteTag(actor(res), idSchema.parse(req.params.id))
    res.status(204).end()
  })
  return router
}
