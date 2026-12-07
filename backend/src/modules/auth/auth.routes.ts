import { Router } from 'express'
import { authenticate, type AuthIdentity, type VerifySession } from './auth.middleware.js'

export function createAuthRouter(verify: VerifySession) {
  const router = Router()
  router.get('/session', authenticate(verify), (_req, res) => {
    const identity = res.locals.auth as AuthIdentity
    res
      .set('Cache-Control', 'no-store')
      .json({ success: true, data: { id: identity.id, role: identity.role } })
  })
  return router
}
