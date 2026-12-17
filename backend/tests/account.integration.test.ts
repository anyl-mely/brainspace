import { createApplicationRouter } from '../src/modules/instructor-application/routes.js'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createLocalObjectStorage, type ObjectStorage } from '../src/storage/object-storage.js'
import { avatarObjectKey, managedAvatarVersion } from '../src/modules/account/avatar.service.js'
import { MAX_AVATAR_INPUT, MAX_AVATAR_OUTPUT } from '../src/modules/account/avatar-image.js'
import { randomUUID } from 'node:crypto'
import { hash, compare } from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { readEnv } from '../src/config/env.js'
import { createDatabase, type Database } from '../src/database/client.js'
import { createSessionVerifier } from '../src/modules/auth/session-verifier.js'
import { createAccountRouter } from '../src/modules/account/account.routes.js'

const enabled = process.env.BRAINSPACE_RUN_DB_TESTS === '1'
const origin = 'http://localhost:5173'
const secret = 'isolated-integration-test-secret-not-for-production'
const password = 'Local-test-password-123!'
const newPassword = 'Local-test-password-456!'
const run = randomUUID()
const studentEmail = `m2a-student-${run}@example.test`
const adminEmail = `m2a-admin-${run}@example.test`
let db: Database
let app: ReturnType<typeof createApp>
let adminId: string
let storageRoot: string | undefined
let storage: ObjectStorage
const emails: { email: string; purpose: string; token: string }[] = []
const mail = async (email: string, purpose: string, token: string) => {
  emails.push({ email, purpose, token })
}
const latestToken = (purpose: string) => {
  const entry = emails.filter((e) => e.email === studentEmail && e.purpose === purpose).at(-1)
  if (!entry) throw new Error('Missing test email')
  return entry.token
}
const auth = (token: string) => `Bearer ${token}`
function cookie(response: { headers: Record<string, unknown> }) {
  const value = response.headers['set-cookie']
  if (!Array.isArray(value) || typeof value[0] !== 'string')
    throw new Error('Missing refresh cookie')
  expect(value[0]).toMatch(/HttpOnly/i)
  expect(value[0]).toMatch(/SameSite=Lax/i)
  expect(value[0]).toMatch(/Path=\/api\/v1\/auth/i)
  return value[0].split(';')[0]!
}
function login(email: string, input = password) {
  return request(app)
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .send({ email, password: input })
}

describe.skipIf(!enabled)('M2-A account integration on isolated PostgreSQL', () => {
  beforeAll(async () => {
    const raw = process.env.DATABASE_URL
    if (!raw || process.env.NODE_ENV !== 'test')
      throw new Error('Explicit test DB configuration required.')
    const url = new URL(raw)
    if (
      url.hostname !== '127.0.0.1' ||
      url.port !== '5434' ||
      url.pathname !== '/brainspace_test' ||
      url.username !== 'brainspace_app'
    )
      throw new Error('Refusing non-test database.')
    db = createDatabase(raw)
    const rows = await db.$queryRaw<
      { db: string; role: string }[]
    >`SELECT current_database() AS db, current_user AS role`
    if (rows[0]?.db !== 'brainspace_test' || rows[0]?.role !== 'brainspace_app')
      throw new Error('Unexpected test database identity.')
    const admin = await db.user.create({
      data: {
        email: adminEmail,
        displayName: 'Temporary test admin',
        emailVerifiedAt: new Date(),
        role: 'ADMIN',
        passwordHash: await hash(password, 12),
      },
    })
    adminId = admin.id
    storageRoot = await mkdtemp(join(tmpdir(), 'brainspace-avatar-integration-'))
    storage = createLocalObjectStorage(storageRoot)
    const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
    const verifySession = createSessionVerifier(db, secret)
    app = createApp(config, {
      verifySession,
      applicationRouter: createApplicationRouter(db, verifySession, storage),
      accountRouter: createAccountRouter(db, secret, verifySession, config, mail, storage),
    })
  }, 30000)
  afterAll(async () => {
    if (!db) return
    try {
      await db.registrationRequest.deleteMany({ where: { email: studentEmail } })
      const own = { applicant: { email: studentEmail } }
      await db.instructorApplicationEvidence.deleteMany({ where: { application: own } })
      await db.instructorApplication.deleteMany({ where: own })
      if (adminId) await db.adminAuditLog.deleteMany({ where: { actorId: adminId } })
      if (adminId)
        await db.user.deleteMany({ where: { email: { in: [studentEmail, adminEmail] } } })
    } finally {
      try {
        await db.$disconnect()
      } finally {
        if (storageRoot) await rm(storageRoot, { recursive: true, force: true })
      }
    }
  })
  it('registers, rotates, revokes, protects profile, changes password, and enforces admin permissions', async () => {
    const post = (path: string, data: Record<string, unknown>) =>
      request(app).post(`/api/v1/auth/${path}`).set('Origin', origin).send(data)
    const start = (email: string) => post('register', { email })
    const verify = (code: string) => post('verify-email', { email: studentEmail, code })
    const finish = (token: string, extra: Record<string, unknown> = {}) =>
      post('complete-registration', {
        token,
        displayName: 'Temporary test student',
        password,
        ...extra,
      })
    expect(
      (await request(app).post('/api/v1/auth/register').send({ email: studentEmail })).status,
    ).toBe(403)
    expect((await post('register', { email: studentEmail, role: 'ADMIN' })).status).toBe(400)
    expect((await post('register', { email: studentEmail, password })).status).toBe(400)
    const started = await start(` ${studentEmail.toUpperCase()} `)
    expect(started.status).toBe(202)
    expect(started.body.data).toEqual({ accepted: true })
    expect(await db.user.findUnique({ where: { email: studentEmail } })).toBeNull()
    expect((await login(studentEmail)).status).toBe(401)
    const originalCode = latestToken('VERIFY_EMAIL')
    expect(originalCode).toMatch(/^\d{6}$/)
    const storedChallenge = await db.registrationRequest.findUniqueOrThrow({
      where: { email: studentEmail },
    })
    expect(storedChallenge.otpHash).toMatch(/^[a-f0-9]{64}$/)
    expect(storedChallenge.otpHash).not.toBe(originalCode)
    expect((await finish(originalCode)).status).toBe(400)
    const sent = emails.length
    expect((await post('resend-verification', { email: studentEmail })).status).toBe(202)
    expect(emails.length).toBe(sent)
    const wrongCode = originalCode === '000000' ? '000001' : '000000'
    for (let i = 0; i < 5; i++) expect((await verify(wrongCode)).status).toBe(400)
    expect(
      (await db.registrationRequest.findUniqueOrThrow({ where: { email: studentEmail } }))
        .failedAttempts,
    ).toBe(5)
    expect((await verify(originalCode)).status).toBe(400)
    // Move only the isolated test challenge outside its cooldown, not the system clock.
    await db.registrationRequest.update({
      where: { email: studentEmail },
      data: { issuedAt: new Date(Date.now() - 60001), expiresAt: new Date(Date.now() - 1) },
    })
    expect((await verify(originalCode)).status).toBe(400)
    expect((await post('resend-verification', { email: studentEmail })).status).toBe(202)
    const secondCode = latestToken('VERIFY_EMAIL')
    // If a random code repeats after the artificially altered timestamp, do not make a flaky assertion.
    if (secondCode !== originalCode) expect((await verify(originalCode)).status).toBe(400)
    const verified = await verify(secondCode)
    expect(verified.status).toBe(200)
    const grant: string = verified.body.data.grant
    expect(grant).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(await db.user.findUnique({ where: { email: studentEmail } })).toBeNull()
    expect((await verify(secondCode)).status).toBe(400)
    expect((await post('reset-password', { token: grant, newPassword })).status).toBe(400)
    expect((await finish(grant, { role: 'ADMIN' })).status).toBe(400)
    expect((await finish(grant, { password: 'a'.repeat(73) })).status).toBe(400)
    const created = await finish(grant)
    expect(created.status).toBe(201)
    expect(created.body.data).toMatchObject({
      email: studentEmail,
      role: 'STUDENT',
      status: 'ACTIVE',
    })
    expect(created.body.data).not.toHaveProperty('passwordHash')
    expect(await db.registrationRequest.findUnique({ where: { email: studentEmail } })).toBeNull()
    const persisted = await db.user.findUniqueOrThrow({ where: { email: studentEmail } })
    expect(persisted.emailVerifiedAt).toBeInstanceOf(Date)
    expect(persisted.passwordHash).not.toBe(password)
    expect(await compare(password, persisted.passwordHash)).toBe(true)
    expect((await finish(grant)).status).toBe(400)
    const countBefore = emails.length
    // The shared request rate limit also covers recovery. Existing account behavior is asserted below.
    expect((await start(studentEmail)).status).toBe(202)
    expect(emails.length).toBe(countBefore)
    expect(await db.user.count({ where: { email: studentEmail } })).toBe(1)
    const wrong = await login(studentEmail, 'Wrong-password-123!')
    expect(wrong.status).toBe(401)
    const signed = await login(studentEmail)
    expect(signed.status).toBe(200)
    const firstCookie = cookie(signed)
    const firstAccess: string = signed.body.data.accessToken
    const stored = await db.session.findFirstOrThrow({ where: { userId: persisted.id } })
    expect(stored.refreshHash).toMatch(/^[a-f0-9]{64}$/)
    expect(firstCookie).not.toContain(stored.refreshHash)
    expect(
      (await request(app).get('/api/v1/auth/session').set('Authorization', auth(firstAccess)))
        .status,
    ).toBe(200)
    expect((await request(app).get('/api/v1/admin/users')).status).toBe(401)
    expect(
      (await request(app).get('/api/v1/admin/users').set('Authorization', auth(firstAccess)))
        .status,
    ).toBe(403)
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me')
          .set('Authorization', auth(firstAccess))
          .send({ role: 'ADMIN' })
      ).status,
    ).toBe(400)
    const profile = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', auth(firstAccess))
      .send({
        displayName: 'Updated student',
        bio: 'Demo bio',
        preferences: { language: 'en' },
      })
    expect(profile.status).toBe(200)
    expect(profile.body.data).toMatchObject({
      id: persisted.id,
      displayName: 'Updated student',
      preferences: { language: 'en' },
    })
    expect(
      (await request(app).post('/api/v1/auth/refresh').set('Cookie', firstCookie)).status,
    ).toBe(403)
    // v4.4: verified, private avatar ownership and immutable replacement lifecycle.
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me')
          .set('Authorization', auth(firstAccess))
          .send({ avatarUrl: 'https://example.test/avatar.png' })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me')
          .set('Authorization', auth(firstAccess))
          .send({ avatarUrl: null })
      ).status,
    ).toBe(400)
    const uploadAvatar = (bytes: Buffer, type = 'image/png') =>
      request(app)
        .post('/api/v1/users/me/avatar')
        .set('Origin', origin)
        .set('Authorization', auth(firstAccess))
        .set('Content-Type', type)
        .send(bytes)
    const avatarPng = await sharp({
      create: { width: 32, height: 48, channels: 3, background: '#4f46e5' },
    })
      .png()
      .toBuffer()
    expect(
      (
        await request(app)
          .post('/api/v1/users/me/avatar')
          .set('Origin', origin)
          .set('Content-Type', 'image/png')
          .send(avatarPng)
      ).status,
    ).toBe(401)
    expect(
      (
        await request(app)
          .post('/api/v1/users/me/avatar')
          .set('Authorization', auth(firstAccess))
          .set('Content-Type', 'image/png')
          .send(avatarPng)
      ).status,
    ).toBe(403)
    expect((await uploadAvatar(Buffer.from('<svg/>'), 'image/svg+xml')).status).toBe(415)
    expect((await uploadAvatar(Buffer.from('not an image'))).status).toBe(400)
    expect((await uploadAvatar(Buffer.alloc(MAX_AVATAR_INPUT + 1))).status).toBe(413)
    const firstAvatar = await uploadAvatar(avatarPng)
    expect(firstAvatar.status).toBe(200)
    expect(firstAvatar.body.data.preferences).toEqual({ language: 'en' })
    const firstRef: string = firstAvatar.body.data.avatarUrl
    const firstVersion = managedAvatarVersion(firstRef)!
    expect(firstVersion).toBeTruthy()
    const avatarGet = (ref: string, token: string) =>
      request(app).get(ref).set('Authorization', auth(token))
    const avatarRead = await avatarGet(firstRef, firstAccess)
    expect(avatarRead.status).toBe(200)
    expect(avatarRead.headers['cache-control']).toBe('no-store')
    expect(avatarRead.body.data.contentType).toBe('image/webp')
    expect(
      await sharp(Buffer.from(avatarRead.body.data.base64, 'base64')).metadata(),
    ).toMatchObject({ format: 'webp', width: 384, height: 384 })
    expect((await request(app).get(firstRef)).status).toBe(401)
    const otherAccount = await login(adminEmail)
    expect(otherAccount.status).toBe(200)
    expect((await avatarGet(firstRef, otherAccount.body.data.accessToken)).status).toBe(404)
    const secondAvatar = await uploadAvatar(avatarPng)
    expect(secondAvatar.status).toBe(200)
    const secondRef: string = secondAvatar.body.data.avatarUrl
    const secondVersion = managedAvatarVersion(secondRef)!
    expect(secondRef).not.toBe(firstRef)
    expect(
      await storage.read(avatarObjectKey(persisted.id, firstVersion), MAX_AVATAR_OUTPUT),
    ).toBeNull()
    expect((await avatarGet(firstRef, firstAccess)).status).toBe(404)
    expect((await avatarGet(secondRef, firstAccess)).status).toBe(200)
    const deletedAvatar = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Origin', origin)
      .set('Authorization', auth(firstAccess))
    expect(deletedAvatar.status).toBe(200)
    expect(deletedAvatar.body.data.avatarUrl).toBeNull()
    expect(
      await storage.read(avatarObjectKey(persisted.id, secondVersion), MAX_AVATAR_OUTPUT),
    ).toBeNull()
    expect((await avatarGet(secondRef, firstAccess)).status).toBe(404)
    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', firstCookie)
    expect(rotated.status).toBe(200)
    const rotatedCookie = cookie(rotated)
    expect(rotatedCookie).not.toBe(firstCookie)
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', origin)
          .set('Cookie', firstCookie)
      ).status,
    ).toBe(401)
    const rotatedAccess: string = rotated.body.data.accessToken
    expect(
      (
        await request(app)
          .post('/api/v1/auth/logout')
          .set('Origin', origin)
          .set('Cookie', rotatedCookie)
          .set('Authorization', auth(rotatedAccess))
      ).status,
    ).toBe(204)
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', auth(rotatedAccess))).status,
    ).toBe(401)
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', auth(firstAccess))).status,
    ).toBe(401)
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', origin)
          .set('Cookie', rotatedCookie)
      ).status,
    ).toBe(401)
    const next = await login(studentEmail)
    expect(next.status).toBe(200)
    const nextAccess: string = next.body.data.accessToken
    const change = await request(app)
      .post('/api/v1/users/me/change-password')
      .set('Origin', origin)
      .set('Authorization', auth(nextAccess))
      .send({ currentPassword: password, newPassword })
    expect(change.status).toBe(204)
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', auth(nextAccess))).status,
    ).toBe(401)
    expect((await login(studentEmail)).status).toBe(401)
    const afterChange = await login(studentEmail, newPassword)
    expect(afterChange.status).toBe(200)
    // A fresh router models a new IP rate-limit window; persistent per-account limits are unchanged.
    const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
    const verifySession = createSessionVerifier(db, secret)
    app = createApp(config, {
      verifySession,
      applicationRouter: createApplicationRouter(db, verifySession, storage),
      accountRouter: createAccountRouter(db, secret, verifySession, config, mail, storage),
    })
    const recoveryUnknown = await post('forgot-password', { email: 'missing-account@example.test' })
    const recovery = await post('forgot-password', { email: studentEmail })
    expect(recoveryUnknown.status).toBe(202)
    expect(recovery.status).toBe(202)
    expect(recovery.body).toEqual(recoveryUnknown.body)
    const resetCode = latestToken('RESET_PASSWORD')
    expect(resetCode).toMatch(/^\d{6}$/)
    expect((await post('verify-email', { email: studentEmail, code: resetCode })).status).toBe(400)
    expect(
      (
        await post('verify-reset-code', {
          email: studentEmail,
          code: resetCode === '000000' ? '000001' : '000000',
        })
      ).status,
    ).toBe(400)
    const resetVerified = await post('verify-reset-code', { email: studentEmail, code: resetCode })
    expect(resetVerified.status).toBe(200)
    const resetToken: string = resetVerified.body.data.grant
    expect((await post('verify-reset-code', { email: studentEmail, code: resetCode })).status).toBe(
      400,
    )
    expect((await finish(resetToken)).status).toBe(400)
    const recoveredPassword = 'Recovered-test-password-789!'
    const recoveryKey = {
      userId_purpose: { userId: persisted.id, purpose: 'RESET_PASSWORD' as const },
    }
    const resetGrant = await db.accountEmailToken.findUniqueOrThrow({ where: recoveryKey })
    await db.accountEmailToken.update({
      where: recoveryKey,
      data: { expiresAt: new Date(Date.now() - 1) },
    })
    const expiredReset = await post('reset-password', {
      token: resetToken,
      newPassword: recoveredPassword,
    })
    expect(expiredReset.status).toBe(400)
    expect(expiredReset.body.error.code).toBe('INVALID_EMAIL_TOKEN')
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(afterChange.body.data.accessToken))
      ).status,
    ).toBe(200)
    // Restore only the isolated fixture's deadline to exercise successful consumption and replay.
    await db.accountEmailToken.update({
      where: recoveryKey,
      data: { expiresAt: resetGrant.expiresAt },
    })
    expect(
      (await post('reset-password', { token: resetToken, newPassword: recoveredPassword })).status,
    ).toBe(204)
    expect(
      (await post('reset-password', { token: resetToken, newPassword: recoveredPassword })).status,
    ).toBe(400)
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(afterChange.body.data.accessToken))
      ).status,
    ).toBe(401)
    expect(
      (
        await request(app)
          .post('/api/v1/auth/refresh')
          .set('Origin', origin)
          .set('Cookie', cookie(afterChange))
      ).status,
    ).toBe(401)
    expect((await login(studentEmail, newPassword)).status).toBe(401)
    const recovered = await login(studentEmail, recoveredPassword)
    expect(recovered.status).toBe(200)
    const admin = await login(adminEmail)
    expect(admin.status).toBe(200)
    const adminAccess: string = admin.body.data.accessToken
    const list = await request(app)
      .get('/api/v1/admin/users')
      .query({ search: run, role: 'STUDENT', status: 'ACTIVE', page: 1, limit: 1 })
      .set('Authorization', auth(adminAccess))
    expect(list.status).toBe(200)
    expect(list.body.data.pagination.total).toBe(1)
    expect(list.body.data.items[0]).toMatchObject({ id: persisted.id, role: 'STUDENT' })
    expect(list.body.data.items[0]).not.toHaveProperty('passwordHash')
    expect(list.body.data.items[0]).not.toHaveProperty('preferences')
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${adminId}`)
          .set('Authorization', auth(adminAccess))
          .send({ role: 'STUDENT' })
      ).status,
    ).toBe(409)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${adminId}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'LOCKED' })
      ).status,
    ).toBe(409)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${randomUUID()}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'LOCKED' })
      ).status,
    ).toBe(404)
    // M2-A v4.6 regression: this token must be valid before the administrative change.
    const recoveredAccess: string = recovered.body.data.accessToken
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', auth(recoveredAccess)))
        .status,
    ).toBe(200)
    const promote = await request(app)
      .patch(`/api/v1/admin/users/${persisted.id}`)
      .set('Authorization', auth(adminAccess))
      .send({ role: 'INSTRUCTOR' })
    expect(promote.status).toBe(409)
    expect(promote.body.error.code).toBe('INSTRUCTOR_APPLICATION_REQUIRED')
    await request(app)
      .patch('/api/v1/admin/users/' + persisted.id)
      .set('Authorization', auth(adminAccess))
      .send({ role: 'INSTRUCTOR', status: 'LOCKED' })
      .expect(409)
    await request(app)
      .get('/api/v1/users/me')
      .set('Authorization', auth(recoveredAccess))
      .expect(200)
    const base = '/api/v1/instructor-applications'
    const application = await request(app)
      .post(base)
      .set('Authorization', auth(recoveredAccess))
      .send({
        requestKey: randomUUID(),
        applicantName: 'Test',
        education: 'Test',
        expertise: 'Math',
        motivation: 'Teach',
      })
      .expect(201)
    const id = application.body.data.id
    const testImage = await sharp({
      create: { width: 24, height: 24, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer()
    await request(app)
      .post(base + '/' + id + '/evidence')
      .set('Authorization', auth(recoveredAccess))
      .field('expectedVersion', '1')
      .field('requestKey', randomUUID())
      .field('evidenceType', 'DEGREE')
      .attach('file', testImage, 'TEST.png')
      .expect(201)
    await request(app)
      .post(base + '/' + id + '/submit')
      .set('Authorization', auth(recoveredAccess))
      .send({ expectedVersion: 2, confirmSubmission: true })
      .expect(200)
    const approved = await request(app)
      .post('/api/v1/admin/instructor-applications/' + id + '/decision')
      .set('Authorization', auth(adminAccess))
      .send({ expectedVersion: 3, decision: 'APPROVE', reason: 'Checked' })
      .expect(200)
    expect(approved.body.data.applicant.role).toBe('INSTRUCTOR')
    expect(
      (await request(app).get('/api/v1/users/me').set('Authorization', auth(recoveredAccess)))
        .status,
    ).toBe(401)
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(recovered.body.data.accessToken))
      ).status,
    ).toBe(401)
    const instructor = await login(studentEmail, recoveredPassword)
    expect(instructor.status).toBe(200)
    expect(instructor.body.data.user.role).toBe('INSTRUCTOR')
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${persisted.id}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'LOCKED' })
      ).status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(instructor.body.data.accessToken))
      ).status,
    ).toBe(401)
    expect((await login(studentEmail, recoveredPassword)).status).toBe(401)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${persisted.id}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'ACTIVE' })
      ).status,
    ).toBe(200)
    const currentInstructor = await login(studentEmail, recoveredPassword)
    expect(currentInstructor.status).toBe(200)
    // The successful role change, lock and unlock create exactly three records.
    const auditPath = '/api/v1/admin/audit-logs'
    const auditRequest = () => request(app).get(auditPath).set('Authorization', auth(adminAccess))
    expect((await request(app).get(auditPath)).status).toBe(401)
    expect(
      (
        await request(app)
          .get(auditPath)
          .set('Authorization', auth(currentInstructor.body.data.accessToken))
      ).status,
    ).toBe(403)
    const history = await auditRequest().query({
      actorId: adminId,
      targetId: persisted.id,
      limit: 20,
    })
    expect(history.status).toBe(200)
    expect(history.body.data.pagination.total).toBe(3)
    const events = history.body.data.items as Array<Record<string, unknown>>
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'ROLE_CHANGED',
          actorId: adminId,
          targetId: persisted.id,
          beforeRole: 'STUDENT',
          afterRole: 'INSTRUCTOR',
          beforeStatus: 'ACTIVE',
          afterStatus: 'ACTIVE',
        }),
        expect.objectContaining({
          action: 'STATUS_CHANGED',
          beforeStatus: 'ACTIVE',
          afterStatus: 'LOCKED',
        }),
        expect.objectContaining({
          action: 'STATUS_CHANGED',
          beforeStatus: 'LOCKED',
          afterStatus: 'ACTIVE',
        }),
      ]),
    )
    for (const event of events) {
      expect(Object.keys(event).sort()).toEqual(
        [
          'id',
          'createdAt',
          'actorId',
          'targetId',
          'action',
          'beforeRole',
          'afterRole',
          'beforeStatus',
          'afterStatus',
          'actorDisplayName',
          'targetDisplayName',
        ].sort(),
      )
    }
    expect(
      (
        await auditRequest().query({
          actorId: adminId,
          targetId: persisted.id,
          action: 'STATUS_CHANGED',
          limit: 1,
        })
      ).body.data.pagination.total,
    ).toBe(2)
    expect(
      (
        await auditRequest().query({
          actorId: adminId,
          targetId: persisted.id,
          from: '2099-01-01T00:00:00.000Z',
        })
      ).body.data.pagination.total,
    ).toBe(0)
    expect(
      (
        await auditRequest().query({
          from: '2026-01-02T00:00:00.000Z',
          to: '2026-01-01T00:00:00.000Z',
        })
      ).status,
    ).toBe(400)
    expect((await auditRequest().query({ actorId: 'bad-id' })).status).toBe(400)
    const beforeNoop = await db.user.findUniqueOrThrow({
      where: { id: persisted.id },
      select: { role: true, status: true, updatedAt: true },
    })
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(currentInstructor.body.data.accessToken))
      ).status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${persisted.id}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'ACTIVE' })
      ).status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .patch(`/api/v1/admin/users/${persisted.id}`)
          .set('Authorization', auth(adminAccess))
          .send({ status: 'LOCKED', expectedUpdatedAt: '2000-01-01T00:00:00.000Z' })
      ).status,
    ).toBe(409)
    expect(
      await db.adminAuditLog.count({ where: { actorId: adminId, targetId: persisted.id } }),
    ).toBe(3)
    expect(await db.adminAuditLog.count({ where: { actorId: adminId, targetId: adminId } })).toBe(0)
    const afterNoopAndStale = await db.user.findUniqueOrThrow({
      where: { id: persisted.id },
      select: { role: true, status: true, updatedAt: true },
    })
    expect(afterNoopAndStale).toEqual(beforeNoop)
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(currentInstructor.body.data.accessToken))
      ).status,
    ).toBe(200)
    const combined = await request(app)
      .patch(`/api/v1/admin/users/${persisted.id}`)
      .set('Authorization', auth(adminAccess))
      .send({ role: 'STUDENT', status: 'LOCKED' })
    expect(combined.status).toBe(200)
    expect(
      await db.adminAuditLog.findFirst({
        where: { actorId: adminId, targetId: persisted.id, action: 'ROLE_AND_STATUS_CHANGED' },
      }),
    ).toMatchObject({
      beforeRole: 'INSTRUCTOR',
      afterRole: 'STUDENT',
      beforeStatus: 'ACTIVE',
      afterStatus: 'LOCKED',
    })
    expect(
      (
        await request(app)
          .get('/api/v1/users/me')
          .set('Authorization', auth(currentInstructor.body.data.accessToken))
      ).status,
    ).toBe(401)
    const beforeRollback = await db.user.findUniqueOrThrow({
      where: { id: persisted.id },
      select: { role: true, status: true, updatedAt: true },
    })
    const auditCountBeforeRollback = await db.adminAuditLog.count({
      where: { actorId: adminId, targetId: persisted.id },
    })
    expect(beforeRollback.status).toBe('LOCKED')
    let reachedInvalidAudit = false
    await expect(
      db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: persisted.id }, data: { status: 'ACTIVE' } })
        reachedInvalidAudit = true
        // ROLE_CHANGED requires different roles. The audit constraint must reject this invalid event.
        await tx.adminAuditLog.create({
          data: {
            actorId: adminId,
            targetId: persisted.id,
            action: 'ROLE_CHANGED',
            beforeRole: beforeRollback.role,
            afterRole: beforeRollback.role,
            beforeStatus: 'LOCKED',
            afterStatus: 'ACTIVE',
          },
        })
      }),
    ).rejects.toThrow()
    expect(reachedInvalidAudit).toBe(true)
    expect(
      await db.user.findUniqueOrThrow({
        where: { id: persisted.id },
        select: { role: true, status: true, updatedAt: true },
      }),
    ).toEqual(beforeRollback)
    expect(
      await db.adminAuditLog.count({ where: { actorId: adminId, targetId: persisted.id } }),
    ).toBe(auditCountBeforeRollback)
    const analytics = await request(app)
      .get('/api/v1/admin/analytics')
      .set('Authorization', auth(adminAccess))
    expect(analytics.status).toBe(200)
    expect(Object.keys(analytics.body.data).sort()).toEqual(
      [
        'activeUsers',
        'aiRequests',
        'aiTokens',
        'courses',
        'documents',
        'instructors',
        'users',
      ].sort(),
    )
  }, 120000)
  it('preserves the persisted registration challenge after mail failure and allows a later resend', async () => {
    const email = 'otp-delivery-' + run + '@example.test'
    let attempts = 0
    const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
    const verifySession = createSessionVerifier(db, secret)
    const router = createAccountRouter(
      db,
      secret,
      verifySession,
      config,
      async () => {
        if (++attempts === 1) throw new Error('Simulated SMTP failure')
      },
      storage,
    )
    const isolated = createApp(config, { verifySession, accountRouter: router })
    const send = (path: string) =>
      request(isolated)
        .post('/api/v1/auth/' + path)
        .set('Origin', origin)
        .send({ email })
    try {
      const failed = await send('register')
      expect(failed.status).toBe(202)
      const before = await db.registrationRequest.findUniqueOrThrow({ where: { email } })
      expect(before.otpHash).toMatch(/^[a-f0-9]{64}$/)
      expect(before.requestCount).toBe(1)
      const skipped = await send('resend-verification')
      expect(skipped.status).toBe(202)
      expect(skipped.body).toEqual(failed.body)
      expect(attempts).toBe(1)
      expect(await db.registrationRequest.findUniqueOrThrow({ where: { email } })).toEqual(before)

      await db.registrationRequest.update({
        where: { email },
        data: { issuedAt: new Date(Date.now() - 61_000) },
      })
      const resent = await send('resend-verification')
      expect(resent.status).toBe(202)
      expect(resent.body).toEqual(failed.body)
      expect(attempts).toBe(2)
      const after = await db.registrationRequest.findUniqueOrThrow({ where: { email } })
      expect(after.requestCount).toBe(2)
      expect(after.issuedAt.getTime()).toBeGreaterThanOrEqual(before.issuedAt.getTime())
    } finally {
      await db.registrationRequest.deleteMany({ where: { email } })
    }
  })

  it('limits repeated login requests', async () => {
    const config = readEnv({ NODE_ENV: 'test', CLIENT_URL: origin })
    const verifySession = createSessionVerifier(db, secret)
    const isolated = createApp(config, {
      verifySession,
      accountRouter: createAccountRouter(db, secret, verifySession, config, mail, storage),
    })
    for (let i = 0; i < 12; i++) {
      expect(
        (await request(isolated).post('/api/v1/auth/login').set('Origin', origin).send({})).status,
      ).toBe(400)
    }
    const result = await request(isolated).post('/api/v1/auth/login').set('Origin', origin).send({})
    expect(result.status).toBe(429)
    expect(result.headers['retry-after']).toBeTruthy()
  })
})
