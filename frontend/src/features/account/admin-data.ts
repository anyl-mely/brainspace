import { z } from 'zod'
import { accountUserSchema, roleSchema, statusSchema } from '../auth/account.api'

export const adminUserSchema = accountUserSchema.pick({
  id: true,
  email: true,
  displayName: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  emailVerifiedAt: true,
})
export type AdminUser = z.infer<typeof adminUserSchema>
export const paginationSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
})
export type Pagination = z.infer<typeof paginationSchema>
export const listUsersSchema = z.object({
  items: z.array(adminUserSchema),
  pagination: paginationSchema,
})
export const analyticsSchema = z.object({
  users: z.number(),
  activeUsers: z.number(),
  instructors: z.number(),
  courses: z.number(),
  documents: z.number(),
  aiRequests: z.number(),
  aiTokens: z.number(),
})
export const auditActionSchema = z.enum([
  'ROLE_CHANGED',
  'STATUS_CHANGED',
  'ROLE_AND_STATUS_CHANGED',
])
export const auditEventSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  actorId: z.string(),
  targetId: z.string(),
  actorDisplayName: z.string().nullable(),
  targetDisplayName: z.string().nullable(),
  action: auditActionSchema,
  beforeRole: roleSchema,
  afterRole: roleSchema,
  beforeStatus: statusSchema,
  afterStatus: statusSchema,
})
export const listAuditSchema = z.object({
  items: z.array(auditEventSchema),
  pagination: paginationSchema,
})
export type AuditEvent = z.infer<typeof auditEventSchema>
export type AdminPatch = { role?: 'STUDENT' | 'INSTRUCTOR'; status?: 'ACTIVE' | 'LOCKED' }
export const auditActionLabel: Record<z.infer<typeof auditActionSchema>, string> = {
  ROLE_CHANGED: 'Thay đổi vai trò',
  STATUS_CHANGED: 'Thay đổi trạng thái',
  ROLE_AND_STATUS_CHANGED: 'Thay đổi vai trò và trạng thái',
}
export const formatAdminDate = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  )
export function dateWindow(from: string, through: string): { from?: string; to?: string } {
  const start = from ? new Date(`${from}T00:00:00`) : undefined
  const end = through ? new Date(`${through}T00:00:00`) : undefined
  if (end) end.setDate(end.getDate() + 1)
  return {
    ...(start ? { from: start.toISOString() } : {}),
    ...(end ? { to: end.toISOString() } : {}),
  }
}
export function buildAdminQuery(page: number, filters: Record<string, string>) {
  return new URLSearchParams({
    page: String(page),
    limit: '20',
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '')),
  }).toString()
}
export function readAdminPage(value: string | null, maxPage: number) {
  const page = value && /^\d+$/.test(value) ? Number(value) : 1
  return page >= 1 && page <= maxPage ? page : 1
}
export function canManageUser(currentId: string | undefined, user: AdminUser) {
  return !!currentId && currentId !== user.id
}
