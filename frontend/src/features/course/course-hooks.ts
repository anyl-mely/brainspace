import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth.context'
import type { AuthUser } from '../auth/auth.types'
import { useAccount } from '../auth/account.context'
import { apiRequest } from '../../lib/api/api-client'
import { type z } from 'zod'
import { describeError } from '../auth/account.api'
import { ApiError } from '../../lib/api/api-error'
export function courseError(error: unknown) {
  if (error instanceof ApiError && error.status === 409)
    return 'Trạng thái hoặc dữ liệu khóa học không cho phép thao tác này. Hãy làm mới và kiểm tra lại.'
  if (error instanceof ApiError && error.status === 404)
    return 'Không tìm thấy khóa học hoặc bạn không có quyền truy cập.'
  return describeError(error)
}
export function privateCourseKey(user: AuthUser | null, path: string) {
  return ['course', user?.id, user?.role, path] as const
}
export function useCourseQuery<T>(
  path: string,
  schema: z.ZodType<T>,
  mode: 'public' | 'optional' | 'private' = 'private',
  enabled = true,
  fresh = false,
) {
  const auth = useAuth()
  const account = useAccount()
  const authenticated = auth.status === 'authenticated'
  return useQuery({
    queryKey:
      mode === 'public' ? ['course', 'public', null, path] : privateCourseKey(auth.user, path),
    ...(fresh ? { staleTime: 0, refetchOnMount: 'always' as const } : {}),
    queryFn: ({ signal }) =>
      mode === 'public' || (mode === 'optional' && !authenticated)
        ? apiRequest(path, schema, { signal })
        : account.request(path, schema, { signal }),
    enabled:
      enabled &&
      (mode === 'public' || (mode === 'optional' ? auth.status !== 'checking' : authenticated)),
  })
}
export type CourseCommand = {
  path: string
  method: 'POST' | 'PATCH' | 'DELETE'
  json?: unknown
  schema: z.ZodType<unknown>
  after?: (value: unknown) => void
}
export function useCourseCommand({ singleAttempt = false } = {}) {
  const account = useAccount()
  const auth = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    ...(singleAttempt ? { retry: false, networkMode: 'always' as const } : {}),
    mutationFn: (command: CourseCommand) =>
      account.request(command.path, command.schema, {
        method: command.method,
        ...(singleAttempt ? { retryUnauthorized: false } : {}),
        ...(command.json !== undefined ? { json: command.json } : {}),
      }),
    onSuccess: async (value, command) => {
      await queryClient.invalidateQueries({ queryKey: ['course'] })
      if (auth.user?.role === 'ADMIN') {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['account', auth.user.id, 'admin-course-analytics'],
          }),
          queryClient.invalidateQueries({
            queryKey: ['account', auth.user.id, 'course-audit'],
          }),
        ])
      }
      command.after?.(value)
    },
  })
}

export type PendingAction = {
  title: string
  message: string
  command: CourseCommand
  danger?: boolean
}
export function useConfirmedCommand() {
  const mutation = useCourseCommand()
  const [pending, setPending] = useState<PendingAction | null>(null)
  function choose(action: PendingAction) {
    mutation.reset()
    setPending(action)
  }
  function close() {
    setPending(null)
  }
  return { pending, mutation, choose, close }
}
