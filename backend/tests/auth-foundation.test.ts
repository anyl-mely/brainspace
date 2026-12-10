import { describe, expect, it, vi } from 'vitest'
import express from 'express'
import request from 'supertest'
import { SignJWT } from 'jose'
import { authenticate, authorize } from '../src/modules/auth/auth.middleware.js'
import {
  createSessionVerifier,
  JWT_AUDIENCE,
  JWT_ISSUER,
} from '../src/modules/auth/session-verifier.js'
import { requestId } from '../src/middlewares/request-id.js'
import { errorHandler } from '../src/middlewares/error-handler.js'
import type { Database } from '../src/database/client.js'
import type { VerifySession } from '../src/modules/auth/auth.middleware.js'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'

const userId = '10000000-0000-4000-8000-000000000011'
const sessionId = '10000000-0000-4000-8000-000000000012'
const secret = 'unit-test-only-secret-at-least-32-bytes'
function testApp(verify: VerifySession) {
  const app = express()
  app.use(requestId)
  app.get('/admin', authenticate(verify), authorize('ADMIN'), (_req, res) => {
    res.status(200).json({ success: true })
  })
  app.use(errorHandler)
  return app
}
async function sign(key = secret, expires = '5m') {
  return new SignJWT({ sid: sessionId, role: 'ADMIN' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime(expires)
    .sign(new TextEncoder().encode(key))
}
function mockDb(session: unknown) {
  const findFirst = vi.fn().mockResolvedValue(session)
  return { db: { session: { findFirst } } as unknown as Database, findFirst }
}

describe('Authentication foundation', () => {
  it('rejects missing bearer token and fake identity headers', async () => {
    const verify = vi.fn<VerifySession>().mockResolvedValue(null)
    const res = await request(testApp(verify))
      .get('/admin')
      .set('X-Role', 'ADMIN')
      .set('X-User-Id', userId)
    expect(res.status).toBe(401)
    expect(verify).not.toHaveBeenCalled()
  })
  it('rejects invalid session', async () => {
    const res = await request(testApp(async () => null))
      .get('/admin')
      .set('Authorization', 'Bearer invalid')
    expect(res.status).toBe(401)
  })
  it('rejects a verified student on an admin route', async () => {
    const res = await request(testApp(async () => ({ id: userId, role: 'STUDENT', sessionId })))
      .get('/admin')
      .set('Authorization', 'Bearer test')
    expect(res.status).toBe(403)
  })
  it('permits a verified admin in the test harness', async () => {
    const res = await request(testApp(async () => ({ id: userId, role: 'ADMIN', sessionId })))
      .get('/admin')
      .set('Authorization', 'Bearer test')
    expect(res.status).toBe(200)
  })
  it('rejects forged signatures before DB access', async () => {
    const { db, findFirst } = mockDb(null)
    expect(await createSessionVerifier(db, secret)(await sign('different-secret'))).toBeNull()
    expect(findFirst).not.toHaveBeenCalled()
  })
  it('rejects expired tokens before DB access', async () => {
    const { db, findFirst } = mockDb(null)
    expect(await createSessionVerifier(db, secret)(await sign(secret, '-5m'))).toBeNull()
    expect(findFirst).not.toHaveBeenCalled()
  })
  it('rejects unavailable sessions', async () => {
    const { db } = mockDb(null)
    expect(await createSessionVerifier(db, secret)(await sign())).toBeNull()
  })
  it('takes role from the active persisted session, not JWT role', async () => {
    const { db, findFirst } = mockDb({ id: sessionId, user: { id: userId, role: 'STUDENT' } })
    expect(await createSessionVerifier(db, secret)(await sign())).toEqual({
      id: userId,
      role: 'STUDENT',
      sessionId,
    })
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: sessionId,
          userId,
          revokedAt: null,
          expiresAt: { gt: expect.any(Date) },
          user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
        }),
      }),
    )
  })
  it('fails closed when production session verification is not configured', async () => {
    const app = createApp(readEnv({ NODE_ENV: 'test' }))
    expect(
      (await request(app).get('/api/v1/auth/session').set('Authorization', 'Bearer fake')).status,
    ).toBe(401)
  })
  it('returns 503 when DB readiness is unavailable', async () => {
    const app = createApp(readEnv({ NODE_ENV: 'test' }))
    expect((await request(app).get('/api/v1/ready')).status).toBe(503)
  })
  it('returns 200 when DB readiness is verified', async () => {
    const app = createApp(readEnv({ NODE_ENV: 'test' }), { checkDatabase: async () => true })
    expect((await request(app).get('/api/v1/ready')).status).toBe(200)
  })
})
