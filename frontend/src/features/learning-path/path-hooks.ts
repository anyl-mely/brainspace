import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { describeError } from '../auth/account.api'
import { useAuth } from '../auth/auth.context'
import { listParams, suffix } from './path-data'

export function pathError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập.'
    if (error.status === 409)
      return 'Lộ trình đã thay đổi. Hãy kiểm tra lại danh sách nhiệm vụ rồi thử lại.'
    if (error.code === 'NETWORK_ERROR')
      return 'Mất kết nối. Hãy kiểm tra dữ liệu trước khi thử lại.'
  }
  return describeError(error)
}
export function usePathLinks() {
  const [params, setParams] = useSearchParams()
  const filters = listParams(params)
  const search = suffix(filters)
  return {
    filters,
    setParams,
    search,
    list: '/app/paths' + search,
    detail: (id: string) => '/app/paths/' + id + search,
  }
}
function usePathKey() {
  const { user } = useAuth()
  return ['learning-path', user?.id, user?.role] as const
}
export function usePathQuery<T>(path: string, schema: z.ZodType<T>) {
  const account = useAccount()
  const key = usePathKey()
  return useQuery({
    queryKey: [...key, path],
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
    staleTime: 0,
  })
}

type Command = {
  path: string
  method: 'PATCH' | 'POST' | 'DELETE'
  json?: unknown
  schema?: z.ZodType
}
export function usePathMutation() {
  const account = useAccount()
  const client = useQueryClient()
  const key = usePathKey()
  return useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: ({ path, method, schema = z.undefined(), json }: Command) =>
      account.request(path, schema, { method, ...(json !== undefined && { json }) }),
    onSettled: async (_data, error, command) => {
      const removed = command.method === 'DELETE' && command.path.startsWith('/learning-paths/')
      await client.invalidateQueries({
        queryKey: key,
        predicate: (query) => !removed || !!error || query.queryKey.at(-1) !== command.path,
      })
      if (removed && !error)
        client.removeQueries({ queryKey: [...key, command.path], type: 'inactive' })
    },
  })
}
