import { Router } from 'express'
import type { Database } from '../../database/client.js'
import { AppError } from '../../shared/app-error.js'
import { authenticate, authorize, type VerifySession } from '../auth/auth.middleware.js'
import { roles } from '../library/library-db.js'
import { recommendationQuery } from './recommendations.schemas.js'
import { readRecommendations } from './recommendations.service.js'
import { overviewQuery } from './analytics.schemas.js'
import { topicQuery } from './topics.schemas.js'
import { readTopicStats } from './topics.service.js'
import { readAnalytics } from './analytics.service.js'

export function createAnalyticsRouter(db: Database, verify: VerifySession, now = Date.now) {
  const router = Router()
  router.all(
    ['/overview', '/topics', '/recommendations'],
    authenticate(verify),
    authorize(...roles),
    (req, _res, next) => {
      if (req.method !== 'GET') throw new AppError(405, 'METHOD_NOT_ALLOWED', 'GET required.')
      if (
        req.originalUrl.length > 4096 ||
        req.headers['transfer-encoding'] ||
        Number(req.headers['content-length']) > 0
      )
        throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request.')
      next()
    },
  )
  router.get('/recommendations', async (req, res) => {
    recommendationQuery.parse(req.query)
    const data = await readRecommendations(db, res.locals.auth, now)
    res.json({ success: true, data })
  })
  router.get('/topics', async (req, res) => {
    const data = await readTopicStats(db, res.locals.auth, topicQuery.parse(req.query), now)
    res.json({ success: true, data })
  })
  router.get('/overview', async (req, res) => {
    const { days } = overviewQuery.parse(req.query)
    const data = await readAnalytics(db, res.locals.auth, days, now)
    res.json({ success: true, data })
  })
  return router
}
