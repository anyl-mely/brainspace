import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from './auth.middleware.js'

export async function requireRole(
  tx: Prisma.TransactionClient,
  identity: AuthIdentity,
  roles: readonly AuthIdentity['role'][],
) {
  // Recheck persisted session/role inside the write transaction, not JWT claims or request body.
  const session = await tx.session.findFirst({
    where: {
      id: identity.sessionId,
      userId: identity.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { status: 'ACTIVE', emailVerifiedAt: { not: null } },
    },
    select: { user: { select: { role: true } } },
  })
  if (!session) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid or expired session.')
  if (!roles.includes(session.user.role)) throw new AppError(403, 'FORBIDDEN', 'Access denied.')
}
