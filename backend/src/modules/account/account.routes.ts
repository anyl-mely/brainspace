import { raw } from 'express'
import { createObjectStorage, type ObjectStorage } from '../../storage/object-storage.js'
import { createAvatarService } from './avatar.service.js'
import { isAvatarMediaType, MAX_AVATAR_INPUT } from './avatar-image.js'
import {
  Router,
  type Request,
  type Response,
  type RequestHandler,
  type CookieOptions,
} from 'express'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { AppConfig } from '../../config/env.js'
import { AppError } from '../../shared/app-error.js'
import {
  authenticate,
  authorize,
  type AuthIdentity,
  type VerifySession,
} from '../auth/auth.middleware.js'
import { createAccountService } from './account.service.js'
import { createAccountMailSender, type AccountMailSender } from './account-mail.js'
import { createEmailTokenService } from './email-token.service.js'
import { createRegistrationService } from './registration.service.js'
import { emailSchema, passwordSchema } from './account.schemas.js'
import {
  registerSchema,
  completeRegistrationSchema,
  loginSchema,
  profileSchema,
  changePasswordSchema,
  listUsersSchema,
  adminPatchSchema,
  listAuditSchema,
} from './account.schemas.js'

const COOKIE = 'brainspace_refresh'
const validToken = /^[A-Za-z0-9_-]{43}$/
function getRefresh(req: Request) {
  const values = (req.get('Cookie') ?? '')
    .split(';')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(`${COOKIE}=`))
  const token = values.length === 1 ? values[0]?.slice(COOKIE.length + 1) : undefined
  return token && validToken.test(token) ? token : null
}

export function rateLimit(max: number, windowMs = 60000): RequestHandler {
  const buckets = new Map<string, { count: number; expires: number }>()
  return (req, res, next) => {
    const now = Date.now()
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown'
    let bucket = buckets.get(key)
    if (!bucket || bucket.expires <= now) {
      if (buckets.size >= 5000) {
        for (const [id, item] of buckets) if (item.expires <= now) buckets.delete(id)
        if (buckets.size >= 5000 && !buckets.has(key)) {
          res.set('Retry-After', '60')
          throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later.')
        }
      }
      bucket = { count: 0, expires: now + windowMs }
      buckets.set(key, bucket)
    }
    if (++bucket.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.expires - now) / 1000))))
      throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Try again later.')
    }
    next()
  }
}

export function createAccountRouter(
  db: Database,
  secret: string,
  verify: VerifySession,
  config: AppConfig,
  mailSender?: AccountMailSender,
  storage?: ObjectStorage,
) {
  const access = z
    .string()
    .regex(/^\d+m$/)
    .default('15m')
    .parse(process.env.JWT_EXPIRES_IN)
  const accessSeconds = z
    .number()
    .int()
    .min(60)
    .max(900)
    .parse(Number(access.slice(0, -1)) * 60)
  const sessionDays = z.coerce
    .number()
    .int()
    .min(1)
    .max(30)
    .default(7)
    .parse(process.env.SESSION_TTL_DAYS)
  const service = createAccountService(db, secret, { accessSeconds, sessionDays })
  const mail = mailSender ?? createAccountMailSender(config)
  const emailTokens = createEmailTokenService(db, mail, secret)
  const registration = createRegistrationService(db, mail, secret)
  const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
  const avatar = createAvatarService(storage ?? createObjectStorage(config.nodeEnv), service)
  const router = Router()
  const auth = authenticate(verify)
  const admin = authorize('ADMIN')
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  }
  const origin: RequestHandler = (req, _res, next) => {
    const value = req.get('Origin')
    if (!value || !config.clientOrigins.includes(value))
      throw new AppError(403, 'FORBIDDEN', 'Origin is not allowed.')
    next()
  }
  const noStore: RequestHandler = (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  }
  const identity = (res: Response) => res.locals.auth as AuthIdentity
  const send = (res: Response, data: unknown, status = 200) =>
    res.status(status).json({ success: true, data })
  const sendSession = (res: Response, result: Awaited<ReturnType<typeof service.login>>) => {
    res.cookie(COOKIE, result.refresh, { ...cookieOptions, expires: result.expiresAt })
    send(res, { user: result.user, accessToken: result.accessToken })
  }
  const sendLimit = rateLimit(6, 60000)
  const verifyLimit = rateLimit(20, 60000)
  const completeLimit = rateLimit(10, 60000)
  const verifySchema = z.strictObject({ email: emailSchema, code: z.string().regex(/^\d{6}$/) })
  const requestRegistrationCode: RequestHandler = async (req, res) => {
    const { email } = registerSchema.parse(req.body)
    await registration.request(email, res.get('X-Request-Id'))
    send(res, { accepted: true }, 202)
  }
  router.post('/auth/register', noStore, origin, sendLimit, requestRegistrationCode)
  router.post('/auth/resend-verification', noStore, origin, sendLimit, requestRegistrationCode)
  router.post('/auth/verify-email', noStore, origin, verifyLimit, async (req, res) => {
    const { email, code } = verifySchema.parse(req.body)
    send(res, await registration.verify(email, code))
  })
  router.post('/auth/complete-registration', noStore, origin, completeLimit, async (req, res) => {
    send(res, await registration.complete(completeRegistrationSchema.parse(req.body)), 201)
  })
  router.post('/auth/forgot-password', noStore, origin, sendLimit, async (req, res) => {
    const { email } = registerSchema.parse(req.body)
    await emailTokens.request(email, res.get('X-Request-Id'))
    send(res, { accepted: true }, 202)
  })
  router.post('/auth/verify-reset-code', noStore, origin, verifyLimit, async (req, res) => {
    const { email, code } = verifySchema.parse(req.body)
    send(res, await emailTokens.verify(email, code))
  })
  router.post('/auth/reset-password', noStore, origin, completeLimit, async (req, res) => {
    const { token, newPassword } = z
      .strictObject({ token: tokenSchema, newPassword: passwordSchema })
      .parse(req.body)
    await emailTokens.resetPassword(token, newPassword)
    res.clearCookie(COOKIE, cookieOptions).status(204).end()
  })
  router.post('/auth/login', noStore, origin, rateLimit(12), async (req, res) => {
    sendSession(res, await service.login(loginSchema.parse(req.body)))
  })
  router.post('/auth/refresh', noStore, origin, rateLimit(60), async (req, res) => {
    const token = getRefresh(req)
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
    sendSession(res, await service.refresh(token))
  })
  router.post('/auth/logout', noStore, origin, async (req, res) => {
    const bearer = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') ?? '')?.[1]
    const verified = bearer && bearer.length <= 4096 ? await verify(bearer) : null
    await service.logout(getRefresh(req), verified)
    res.clearCookie(COOKIE, cookieOptions).status(204).end()
  })
  router.get('/users/me', noStore, auth, async (_req, res) => {
    send(res, await service.profile(identity(res)))
  })
  router.patch('/users/me', noStore, auth, async (req, res) => {
    send(res, await service.updateProfile(identity(res), profileSchema.parse(req.body)))
  })
  const avatarLimit = rateLimit(10, 60000)
  const avatarMedia: RequestHandler = (req, _res, next) => {
    if (!isAvatarMediaType(req.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() ?? '')) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Only JPEG, PNG and WebP images are accepted.',
      )
    }
    next()
  }
  router.post(
    '/users/me/avatar',
    noStore,
    origin,
    auth,
    avatarLimit,
    avatarMedia,
    raw({
      type: ['image/jpeg', 'image/png', 'image/webp'],
      limit: MAX_AVATAR_INPUT,
      inflate: false,
    }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body))
        throw new AppError(400, 'INVALID_AVATAR', 'Image bytes required.')
      const type = req.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() ?? ''
      send(res, await avatar.upload(identity(res), req.body, type))
    },
  )
  router.get('/users/me/avatar/:version', noStore, auth, async (req, res) => {
    const version = z.uuid().parse(req.params.version)
    send(res, await avatar.read(identity(res), version))
  })
  router.delete('/users/me/avatar', noStore, origin, auth, avatarLimit, async (_req, res) => {
    send(res, await avatar.remove(identity(res)))
  })
  router.post(
    '/users/me/change-password',
    noStore,
    origin,
    auth,
    rateLimit(10),
    async (req, res) => {
      await service.changePassword(identity(res), changePasswordSchema.parse(req.body))
      res.clearCookie(COOKIE, cookieOptions).status(204).end()
    },
  )
  router.get('/admin/users', noStore, auth, admin, async (req, res) => {
    send(res, await service.listUsers(listUsersSchema.parse(req.query)))
  })
  router.patch('/admin/users/:id', noStore, auth, admin, async (req, res) => {
    send(
      res,
      await service.updateUser(
        identity(res),
        z.uuid().parse(req.params.id),
        adminPatchSchema.parse(req.body),
      ),
    )
  })
  router.get('/admin/audit-logs', noStore, auth, admin, async (req, res) => {
    send(res, await service.listAudit(identity(res), listAuditSchema.parse(req.query)))
  })
  router.get('/admin/analytics', noStore, auth, admin, async (_req, res) => {
    send(res, await service.analytics())
  })
  return router
}
