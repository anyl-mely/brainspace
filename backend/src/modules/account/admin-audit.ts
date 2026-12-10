import type { UserRole, UserStatus, AdminAuditAction } from '../../generated/prisma/client.js'

type State = { role: UserRole; status: UserStatus }

export function classifyAdminChange(before: State, after: State): AdminAuditAction | null {
  const role = before.role !== after.role
  const status = before.status !== after.status
  if (role && status) return 'ROLE_AND_STATUS_CHANGED'
  if (role) return 'ROLE_CHANGED'
  if (status) return 'STATUS_CHANGED'
  return null
}
