import { jwtVerify } from 'jose'
import { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { VerifySession } from './auth.middleware.js'

const claimsSchema = z.object({ sub: z.uuid(), sid: z.uuid() })
export const JWT_ISSUER = 'brainspace-api'
export const JWT_AUDIENCE = 'brainspace-web'

// Verification only. Registration, login, token issuance and rotation are #13.
export function createSessionVerifier(db: Database, secret: string): VerifySession {
  if (Buffer.byteLength(secret, 'utf8') < 32) throw new Error('Invalid JWT secret.')
  const key = new TextEncoder().encode(secret)
  return async (token) => {
    let claims: unknown
    try {
      const result = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        requiredClaims: ['sub', 'sid', 'exp'],
      })
      claims = result.payload
    } catch {
      return null
    }
    const parsed = claimsSchema.safeParse(claims)
    if (!parsed.success) return null
    const session = await db.session.findFirst({
      where: {
        id: parsed.data.sid,
        userId: parsed.data.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
      },
      select: { id: true, user: { select: { id: true, role: true } } },
    })
    if (!session) return null
    return { id: session.user.id, role: session.user.role, sessionId: session.id }
  }
}
