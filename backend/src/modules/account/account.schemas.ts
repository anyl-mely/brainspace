import { z } from 'zod'

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const passwordSchema = z.string().refine((value) => {
  const size = Buffer.byteLength(value, 'utf8')
  return size >= 8 && size <= 72
}, 'Password must contain 8-72 UTF-8 bytes.')
export const registerSchema = z.strictObject({ email: emailSchema })
export const completeRegistrationSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(100),
})
export const loginSchema = z.strictObject({ email: emailSchema, password: passwordSchema })
export const profileSchema = z
  .strictObject({
    displayName: z.string().trim().min(1).max(100).optional(),
    bio: z.string().max(2000).nullable().optional(),
    preferences: z
      .record(z.string(), z.json())
      .refine((value) => JSON.stringify(value).length <= 10000)
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'No profile fields supplied.')
export const changePasswordSchema = z
  .strictObject({ currentPassword: passwordSchema, newPassword: passwordSchema })
  .refine((value) => value.currentPassword !== value.newPassword, 'Choose a different password.')
export const roleSchema = z.enum(['STUDENT', 'INSTRUCTOR', 'ADMIN'])
export const statusSchema = z.enum(['ACTIVE', 'LOCKED'])
export const listUsersSchema = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(150).default(''),
  role: roleSchema.optional(),
  status: statusSchema.optional(),
  sort: z
    .enum(['createdAt:desc', 'createdAt:asc', 'email:asc', 'email:desc'])
    .default('createdAt:desc'),
})
// ADMIN grants are deliberately not exposed by the MVP API.
export const adminPatchSchema = z
  .strictObject({
    role: z.enum(['STUDENT', 'INSTRUCTOR']).optional(),
    status: statusSchema.optional(),
    expectedUpdatedAt: z.iso.datetime().optional(),
  })
  .refine(
    (value) => value.role !== undefined || value.status !== undefined,
    'No administrative fields supplied.',
  )

export const auditActionSchema = z.enum([
  'ROLE_CHANGED',
  'STATUS_CHANGED',
  'ROLE_AND_STATUS_CHANGED',
])
export const listAuditSchema = z
  .strictObject({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    action: auditActionSchema.optional(),
    actorId: z.uuid().optional(),
    targetId: z.uuid().optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
  })
  .refine(
    (value) => !value.from || !value.to || new Date(value.from) < new Date(value.to),
    'Invalid audit time range.',
  )
