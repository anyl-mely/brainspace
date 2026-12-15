import { passwordMessages, passwordValidationMessage } from './password-policy'
import { ApiError } from '../../lib/api/api-error'
import { apiErrorText } from '../../locales/vi-labels'
import { z } from 'zod'
import { apiRequest } from '../../lib/api/api-client'

export const roleSchema = z.enum(['STUDENT', 'INSTRUCTOR', 'ADMIN'])
export const statusSchema = z.enum(['ACTIVE', 'LOCKED'])
export const accountUserSchema = z.object({
  emailVerifiedAt: z.string().nullable(),
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
  preferences: z.json(),
  role: roleSchema,
  status: statusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})
export const accountSessionSchema = z.object({
  user: accountUserSchema,
  accessToken: z.string().min(1),
})
export type AccountUser = z.infer<typeof accountUserSchema>
export type AccountSession = z.infer<typeof accountSessionSchema>
export type AccountRequestOptions = RequestInit & {
  json?: unknown
  binary?: boolean
  retryUnauthorized?: boolean
}
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254))
export const passwordSchema = z.string().superRefine((value, ctx) => {
  const message = passwordValidationMessage(value)
  if (message) ctx.addIssue({ code: 'custom', message })
})
export const loginSchema = z.strictObject({ email: emailSchema, password: passwordSchema })
export const registerSchema = z.strictObject({ email: emailSchema })
export function loginAccount(input: z.infer<typeof loginSchema>) {
  return apiRequest('/auth/login', accountSessionSchema, {
    method: 'POST',
    json: input,
    credentials: 'include',
  })
}
export function registerAccount(input: z.infer<typeof registerSchema>) {
  return apiRequest('/auth/register', z.object({ accepted: z.literal(true) }), {
    method: 'POST',
    json: input,
    credentials: 'include',
  })
}
export function refreshAccount() {
  return apiRequest('/auth/refresh', accountSessionSchema, {
    method: 'POST',
    credentials: 'include',
  })
}
export function logoutAccount(token?: string) {
  return apiRequest('/auth/logout', z.undefined(), {
    method: 'POST',
    credentials: 'include',
    ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
  })
}
export function describeError(error: unknown) {
  if (error instanceof ApiError) return apiErrorText(error.code, error.status)
  if (error instanceof z.ZodError) {
    const passwordMessage = Object.values(passwordMessages).find((message) =>
      error.issues.some((issue) => issue.code === 'custom' && issue.message === message),
    )
    return passwordMessage ?? 'Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.'
  }
  if (error instanceof Error) {
    const safeMessages = [
      'Mật khẩu xác nhận không khớp.',
      'Chọn mật khẩu khác mật khẩu hiện tại và xác nhận chính xác.',
      'Đường dẫn ảnh không hợp lệ.',
    ]
    if (safeMessages.includes(error.message)) return error.message
  }
  return 'Không thể hoàn tất yêu cầu. Vui lòng thử lại.'
}
