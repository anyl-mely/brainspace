import type { RequestHandler } from 'express'
import { AppError } from '../../shared/app-error.js'

export type Role = 'STUDENT' | 'INSTRUCTOR' | 'ADMIN'
export interface AuthIdentity {
  id: string
  role: Role
  sessionId: string
}
export type VerifySession = (token: string) => Promise<AuthIdentity | null>

export function authenticate(verify: VerifySession): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1]
    if (!token || token.length > 4096)
      throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.')
    const identity = await verify(token)
    if (!identity) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
    res.locals.auth = identity
    next()
  }
}
export function authorize(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    const identity = res.locals.auth as AuthIdentity | undefined
    if (!identity) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required.')
    if (!roles.includes(identity.role)) throw new AppError(403, 'FORBIDDEN', 'Access denied.')
    next()
  }
}
