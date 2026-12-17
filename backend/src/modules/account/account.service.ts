import { classifyAdminChange } from './admin-audit.js'
import { randomBytes, createHash } from 'node:crypto'
import { compare, hash, hashSync } from 'bcryptjs'
import { SignJWT } from 'jose'
import type { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { JWT_AUDIENCE, JWT_ISSUER } from '../auth/session-verifier.js'
import type {
  loginSchema,
  profileSchema,
  changePasswordSchema,
  listUsersSchema,
  adminPatchSchema,
  listAuditSchema,
} from './account.schemas.js'

const userSelect = {
  emailVerifiedAt: true,
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  bio: true,
  preferences: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const
const adminSelect = {
  emailVerifiedAt: true,
  id: true,
  email: true,
  displayName: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const
const dummyHash = hashSync('dummy-only-not-a-real-password', 12)
const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.')
const invalidSession = () => new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
const notFound = () => new AppError(404, 'NOT_FOUND', 'Resource not found.')
const hashRefresh = (token: string) => createHash('sha256').update(token).digest('hex')
const newRefresh = () => randomBytes(32).toString('base64url')
const hasCode = (error: unknown, code: string) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === code

async function serial<T>(
  db: Database,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(fn, { isolationLevel: 'Serializable' })
    } catch (error) {
      if (!hasCode(error, 'P2034')) throw error
      if (attempt === 2) throw new AppError(409, 'CONFLICT', 'Concurrent update. Please retry.')
    }
  }
  throw new AppError(409, 'CONFLICT', 'Concurrent update. Please retry.')
}

async function assertActive(tx: Prisma.TransactionClient, identity: AuthIdentity, admin = false) {
  const session = await tx.session.findFirst({
    where: {
      id: identity.sessionId,
      userId: identity.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
    },
    select: { user: { select: { id: true, role: true, passwordHash: true } } },
  })
  if (!session) throw invalidSession()
  if (admin && session.user.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Access denied.')
  return session.user
}

type AccountState = Prisma.UserGetPayload<{ select: { id: true; role: true; status: true } }>
export async function applyAccountChange(
  tx: Prisma.TransactionClient,
  identity: AuthIdentity,
  target: AccountState,
  role: AccountState['role'],
  status: AccountState['status'],
) {
  const { id } = target
  const action = classifyAdminChange(target, { role, status })
  if (!action)
    return {
      user: await tx.user.findUniqueOrThrow({ where: { id }, select: adminSelect }),
      auditId: null,
    }
  const updated = await tx.user.update({
    where: { id },
    data: { role, status },
    select: adminSelect,
  })
  if (role !== target.role || status === 'LOCKED')
    await tx.session.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  if (status === 'LOCKED')
    await tx.accountEmailToken.updateMany({
      where: { userId: id, consumedAt: null },
      data: { consumedAt: new Date() },
    })
  if (status === 'LOCKED' || role !== target.role) {
    await tx.registrationRequest.deleteMany({ where: { email: updated.email } })
  }
  const audit = await tx.adminAuditLog.create({
    select: { id: true },
    data: {
      actorId: identity.id,
      targetId: id,
      action,
      beforeRole: target.role,
      afterRole: role,
      beforeStatus: target.status,
      afterStatus: status,
    },
  })

  return { user: updated, auditId: audit.id }
}

export function createAccountService(
  db: Database,
  secret: string,
  options: { accessSeconds: number; sessionDays: number },
) {
  const key = new TextEncoder().encode(secret)
  async function sign(userId: string, sessionId: string, expiresAt: Date) {
    const expiry = Math.min(
      Math.floor(expiresAt.getTime() / 1000),
      Math.floor(Date.now() / 1000) + options.accessSeconds,
    )
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(JWT_ISSUER)
      .setAudience(JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(expiry)
      .sign(key)
  }
  return {
    async login(input: z.infer<typeof loginSchema>) {
      const candidate = await db.user.findUnique({
        where: { email: input.email },
        select: { id: true, passwordHash: true, status: true, emailVerifiedAt: true },
      })
      const matches = await compare(input.password, candidate?.passwordHash ?? dummyHash)
      if (!candidate || !matches || candidate.status !== 'ACTIVE') throw invalidCredentials()
      if (!candidate.emailVerifiedAt)
        throw new AppError(
          403,
          'EMAIL_NOT_VERIFIED',
          'Verify your email before signing in. Use Resend verification if needed.',
        )
      const refresh = newRefresh()
      const expiresAt = new Date(Date.now() + options.sessionDays * 86400000)
      const result = await serial(db, async (tx) => {
        // Order session issuance against promotions and account locks.
        await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.id}::uuid FOR SHARE`
        const user = await tx.user.findUnique({
          where: { id: candidate.id },
          select: { id: true, status: true, passwordHash: true, emailVerifiedAt: true },
        })
        if (
          !user ||
          user.status !== 'ACTIVE' ||
          !user.emailVerifiedAt ||
          user.passwordHash !== candidate.passwordHash
        )
          throw invalidCredentials()
        const session = await tx.session.create({
          data: { userId: user.id, refreshHash: hashRefresh(refresh), expiresAt },
          select: { id: true },
        })
        const dto = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: userSelect })
        return { user: dto, sessionId: session.id }
      })
      return {
        user: result.user,
        accessToken: await sign(result.user.id, result.sessionId, expiresAt),
        refresh,
        expiresAt,
      }
    },
    async refresh(oldToken: string) {
      const refresh = newRefresh()
      const result = await serial(db, async (tx) => {
        const session = await tx.session.findFirst({
          where: {
            refreshHash: hashRefresh(oldToken),
            revokedAt: null,
            expiresAt: { gt: new Date() },
            user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
          },
          select: { id: true, expiresAt: true, user: { select: userSelect } },
        })
        if (!session) throw invalidSession()
        const changed = await tx.session.updateMany({
          where: {
            id: session.id,
            refreshHash: hashRefresh(oldToken),
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { refreshHash: hashRefresh(refresh) },
        })
        if (changed.count !== 1) throw invalidSession()
        return session
      })
      return {
        user: result.user,
        accessToken: await sign(result.user.id, result.id, result.expiresAt),
        refresh,
        expiresAt: result.expiresAt,
      }
    },
    async logout(refresh: string | null, identity: AuthIdentity | null) {
      if (!refresh && !identity) return
      await db.session.updateMany({
        where: {
          revokedAt: null,
          OR: [
            ...(refresh ? [{ refreshHash: hashRefresh(refresh) }] : []),
            ...(identity ? [{ id: identity.sessionId, userId: identity.id }] : []),
          ],
        },
        data: { revokedAt: new Date() },
      })
    },
    async profile(identity: AuthIdentity) {
      const user = await db.user.findUnique({
        where: { id: identity.id, status: 'ACTIVE', emailVerifiedAt: { not: null } },
        select: userSelect,
      })
      if (!user) throw invalidSession()
      return user
    },
    async updateProfile(identity: AuthIdentity, input: z.infer<typeof profileSchema>) {
      return serial(db, async (tx) => {
        await assertActive(tx, identity)
        return tx.user.update({
          where: { id: identity.id },
          data: {
            ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),

            ...(input.bio !== undefined ? { bio: input.bio } : {}),
            ...(input.preferences !== undefined
              ? { preferences: input.preferences as Prisma.InputJsonObject }
              : {}),
          },
          select: userSelect,
        })
      })
    },
    async replaceAvatar(identity: AuthIdentity, expected: string | null, next: string | null) {
      return serial(db, async (tx) => {
        await assertActive(tx, identity)
        const changed = await tx.user.updateMany({
          where: { id: identity.id, avatarUrl: expected },
          data: { avatarUrl: next },
        })
        if (changed.count !== 1)
          throw new AppError(409, 'CONFLICT', 'Avatar changed. Please retry.')
        return tx.user.findUniqueOrThrow({ where: { id: identity.id }, select: userSelect })
      })
    },
    async changePassword(identity: AuthIdentity, input: z.infer<typeof changePasswordSchema>) {
      const user = await db.user.findUnique({
        where: { id: identity.id },
        select: { passwordHash: true },
      })
      if (!user || !(await compare(input.currentPassword, user.passwordHash)))
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.')
      const passwordHash = await hash(input.newPassword, 12)
      await serial(db, async (tx) => {
        const active = await assertActive(tx, identity)
        if (active.passwordHash !== user.passwordHash) throw invalidSession()
        await tx.user.update({ where: { id: identity.id }, data: { passwordHash } })
        await tx.accountEmailToken.updateMany({
          where: { userId: identity.id, purpose: 'RESET_PASSWORD', consumedAt: null },
          data: { consumedAt: new Date() },
        })
        await tx.session.updateMany({
          where: { userId: identity.id, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      })
    },
    async listUsers(input: z.infer<typeof listUsersSchema>) {
      const where: Prisma.UserWhereInput = {
        ...(input.role ? { role: input.role } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.search
          ? {
              OR: [
                { email: { contains: input.search, mode: 'insensitive' } },
                { displayName: { contains: input.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      }
      const direction = input.sort.endsWith(':asc') ? 'asc' : 'desc'
      const orderBy: Prisma.UserOrderByWithRelationInput[] = [
        input.sort.startsWith('email:') ? { email: direction } : { createdAt: direction },
        { id: 'asc' },
      ]
      const [items, total] = await db.$transaction(
        [
          db.user.findMany({
            where,
            select: adminSelect,
            orderBy,
            skip: (input.page - 1) * input.limit,
            take: input.limit,
          }),
          db.user.count({ where }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return { items, pagination: { page: input.page, limit: input.limit, total } }
    },
    async updateUser(identity: AuthIdentity, id: string, input: z.infer<typeof adminPatchSchema>) {
      return serial(db, async (tx) => {
        await assertActive(tx, identity, true)
        const target = await tx.user.findUnique({
          where: { id },
          select: { id: true, role: true, status: true, updatedAt: true },
        })
        if (!target) throw notFound()
        if (
          input.expectedUpdatedAt &&
          new Date(input.expectedUpdatedAt).getTime() !== target.updatedAt.getTime()
        )
          throw new AppError(409, 'CONFLICT', 'Account changed. Reload before retrying.')
        const role = input.role ?? target.role
        const status = input.status ?? target.status
        if (id === identity.id && (role !== 'ADMIN' || status !== 'ACTIVE'))
          throw new AppError(
            409,
            'INVALID_STATE',
            'You cannot lock or demote your own admin account.',
          )
        if (
          target.role === 'ADMIN' &&
          target.status === 'ACTIVE' &&
          (role !== 'ADMIN' || status !== 'ACTIVE')
        ) {
          if ((await tx.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } })) <= 1)
            throw new AppError(
              409,
              'INVALID_STATE',
              'At least one active administrator is required.',
            )
        }
        if (target.role === 'STUDENT' && role === 'INSTRUCTOR')
          throw new AppError(
            409,
            'INSTRUCTOR_APPLICATION_REQUIRED',
            'Approve a submitted instructor application first.',
          )
        return (await applyAccountChange(tx, identity, target, role, status)).user
      })
    },
    async listAudit(identity: AuthIdentity, input: z.infer<typeof listAuditSchema>) {
      return db.$transaction(
        async (tx) => {
          await assertActive(tx, identity, true)
          const where: Prisma.AdminAuditLogWhereInput = {
            ...(input.action ? { action: input.action } : {}),
            ...(input.actorId ? { actorId: input.actorId } : {}),
            ...(input.targetId ? { targetId: input.targetId } : {}),
            ...(input.from || input.to
              ? {
                  createdAt: {
                    ...(input.from ? { gte: new Date(input.from) } : {}),
                    ...(input.to ? { lt: new Date(input.to) } : {}),
                  },
                }
              : {}),
          }
          const items = await tx.adminAuditLog.findMany({
            where,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (input.page - 1) * input.limit,
            take: input.limit,
          })
          const total = await tx.adminAuditLog.count({ where })
          const ids = [...new Set(items.flatMap((item) => [item.actorId, item.targetId]))]
          const people = await tx.user.findMany({
            where: { id: { in: ids } },
            select: { id: true, displayName: true },
          })
          const names = new Map(people.map((person) => [person.id, person.displayName]))
          return {
            items: items.map((item) => ({
              ...item,
              actorDisplayName: names.get(item.actorId) ?? null,
              targetDisplayName: names.get(item.targetId) ?? null,
            })),
            pagination: { page: input.page, limit: input.limit, total },
          }
        },
        { isolationLevel: 'RepeatableRead' },
      )
    },
    async analytics() {
      const [users, activeUsers, instructors, courses, documents, ai] = await db.$transaction(
        [
          db.user.count(),
          db.user.count({ where: { status: 'ACTIVE' } }),
          db.user.count({ where: { role: 'INSTRUCTOR' } }),
          db.course.count(),
          db.document.count({ where: { status: { not: 'DELETING' } } }),
          db.aiUsageLog.aggregate({ _count: { _all: true }, _sum: { tokenCount: true } }),
        ],
        { isolationLevel: 'RepeatableRead' },
      )
      return {
        users,
        activeUsers,
        instructors,
        courses,
        documents,
        aiRequests: ai._count._all,
        aiTokens: ai._sum.tokenCount ?? 0,
      }
    },
  }
}
