import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAuth } from '../auth/auth.context'
import { useAccount } from '../auth/account.context'
import { describeError } from '../auth/account.api'
import { documents, useLibraryKey } from '../library/library-data'

const summary = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  documentId: z.uuid().nullable(),
  document: z.object({ id: z.uuid(), title: z.string() }).nullable(),
})
export const note = summary.extend({ markdown: z.string() })
export const notes = z.object({
  items: z.array(summary),
  pagination: z.object({
    page: z.int().positive(),
    limit: z.int().positive(),
    total: z.int().nonnegative(),
  }),
})
export type Note = z.infer<typeof note>
export type Summary = z.infer<typeof summary>
type Fields = Pick<Note, 'title' | 'markdown' | 'documentId'>
type Change =
  | { method: 'POST'; json: Fields }
  | { method: 'PATCH'; id: string; json: Partial<Fields> }
  | { method: 'DELETE'; id: string }
export function useNotesKey() {
  const { user } = useAuth()
  return ['notes', user?.id, user?.role] as const
}
export function useNotesQuery<T>(path: string, schema: z.ZodType<T>) {
  const account = useAccount()
  return useQuery({
    queryKey: [...useNotesKey(), path],
    staleTime: 0,
    // A background reload must not replace the editor's baseline or discard its draft.
    refetchOnReconnect: path.startsWith('/notes?'),
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
  })
}
export function useDocuments() {
  const account = useAccount()
  return useInfiniteQuery({
    queryKey: [...useLibraryKey(), 'note-options'],
    initialPageParam: 1,
    staleTime: 0,
    queryFn: ({ signal, pageParam }) =>
      account.request('/documents?limit=100&page=' + pageParam, documents, { signal }),
    getNextPageParam: ({ pagination: p }) => (p.page * p.limit < p.total ? p.page + 1 : undefined),
    select: (data) => new Map(data.pages.flatMap((p) => p.items).map((doc) => [doc.id, doc.title])),
  })
}
export function useNoteChange() {
  const account = useAccount()
  const client = useQueryClient()
  const key = useNotesKey()
  const checkSession = useRef(false)
  return useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: async (command: Change) => {
      // After a 401, only a new user action may attempt the write again.
      // Let AuthProvider refresh on a read and verify the draft's original identity.
      if (checkSession.current) {
        await account.request(
          '/auth/session',
          z.object({ id: z.literal(key[1]), role: z.literal(key[2]) }),
        )
        checkSession.current = false
      }
      const path = command.method === 'POST' ? '/notes' : '/notes/' + command.id
      const options = { method: command.method, retryUnauthorized: false }
      if (command.method === 'DELETE') return account.request(path, z.undefined(), options)
      return account.request(path, note, { ...options, json: command.json })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) checkSession.current = true
    },
    onSuccess: async (_data, command) => {
      if (command.method === 'DELETE')
        client.removeQueries({ queryKey: [...key, '/notes/' + command.id] })
      // Refresh mounted lists, never replace a draft with a detail refetch.
      await client.invalidateQueries({ queryKey: key, refetchType: 'none' })
      await client.refetchQueries({
        queryKey: key,
        type: 'active',
        predicate: (q) => String(q.queryKey.at(-1)).startsWith('/notes?'),
      })
    },
  })
}
export function noteError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK_ERROR') return 'Mất kết nối. Kiểm tra mạng và thử lại.'
    if (error.status === 401)
      return 'Phiên đã hết hạn. Hãy thử lại để kiểm tra phiên trước khi tiếp tục.'
    if (error.status === 404)
      return 'Không tìm thấy ghi chú hoặc tài liệu của bạn. Nếu tài liệu đã bị xóa, hãy bỏ liên kết.'
    if (error.status === 413) return 'Dữ liệu gửi đi quá lớn. Hãy rút ngắn nội dung.'
    if (error.status === 400) return 'Kiểm tra lại tiêu đề, nội dung Markdown và tài liệu đã chọn.'
    if (error.status === 409) return 'Dữ liệu vừa thay đổi. Hãy kiểm tra lại trước khi lưu.'
  }
  return describeError(error)
}
