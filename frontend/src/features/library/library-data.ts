import { z } from 'zod'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { useAuth } from '../auth/auth.context'
import { useAccount } from '../auth/account.context'
import { describeError } from '../auth/account.api'
import { ApiError } from '../../lib/api/api-error'

const timestamps = { id: z.uuid(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() }
export const tag = z.object({ ...timestamps, name: z.string() })
export type Tag = z.infer<typeof tag>
export const statuses = z.enum(['UPLOADED', 'PROCESSING', 'READY', 'FAILED'])
export const labels = {
  UPLOADED: 'Đã tải lên',
  PROCESSING: 'Đang xử lý',
  READY: 'Sẵn sàng',
  FAILED: 'Xử lý thất bại',
}
const summary = z.object({
  ...timestamps,
  title: z.string(),
  originalName: z.string(),
  sizeBytes: z
    .int()
    .positive()
    .max(10 * 1024 * 1024),
  mimeType: z.enum(['application/pdf', 'text/plain']),
  status: statuses,
  tags: z.array(tag),
})
export const detail = summary.extend({ extractedText: z.string().nullable() })
export type DocumentInfo = z.infer<typeof summary>
export type DocumentDetail = z.infer<typeof detail>
const pagination = z.object({
  page: z.int().positive(),
  limit: z.int().positive(),
  total: z.int().nonnegative(),
})
export const documents = z.object({ items: z.array(summary), pagination })
export const tags = z.object({ items: z.array(tag), pagination })
export const fileSize = (size: number) =>
  size < 1024
    ? size + ' B'
    : size < 1048576
      ? (size / 1024).toFixed(1) + ' KiB'
      : (size / 1048576).toFixed(1) + ' MiB'
export const stamp = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
export function libraryError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'CLEANUP_PENDING')
      return 'Đã chặn truy cập tài liệu. Hệ thống sẽ tự thử lại việc dọn tệp.'
    if (error.code === 'GRANT_EXPIRED')
      return 'Quyền tải đã hết hạn. Chọn Tải xuống để lấy quyền mới.'
    if (error.code === 'INVALID_PDF')
      return 'PDF không đọc được, có mật khẩu hoặc vượt quá 100 trang.'
    if (error.code === 'NETWORK_ERROR') return 'Mất kết nối. Kiểm tra mạng và thử lại.'
    if (error.status === 413) return 'Tệp vượt quá giới hạn 10 MiB.'
    if (error.status === 415) return 'Chỉ hỗ trợ PDF và TXT UTF-8 đúng định dạng.'
    if (error.status === 404) return 'Không tìm thấy tài liệu hoặc thẻ trong thư viện của bạn.'
    if (error.status === 409)
      return 'Tên thẻ đã tồn tại hoặc dữ liệu đã thay đổi. Hãy kiểm tra lại.'
    if (error.status === 400)
      return 'Dữ liệu không hợp lệ. Kiểm tra tên, nội dung tệp và định dạng UTF-8.'
    if (error.status === 503 || error.status === 429 || error.status === 408)
      return 'Tạm thời không thể xử lý tệp. Vui lòng thử lại.'
  }
  return describeError(error)
}
export function filterParams(input: URLSearchParams) {
  const result = new URLSearchParams()
  const search = input.get('search')?.trim()
  if (search) result.set('search', search.slice(0, 150))
  for (const [key, schema] of Object.entries({
    type: z.enum(['txt', 'pdf']),
    status: statuses,
    tagId: z.uuid(),
    page: z
      .string()
      .regex(/^[1-9]\d{0,5}$/)
      .refine((v) => +v > 1 && +v <= 100000),
  })) {
    const parsed = schema.safeParse(input.get(key))
    if (parsed.success) result.set(key, parsed.data)
  }
  return result
}
export function useLibraryLinks() {
  const [params, setParams] = useSearchParams()
  const filters = filterParams(params)
  const suffix = filters.size ? '?' + filters : ''
  return {
    filters,
    suffix,
    list: '/app/library' + suffix,
    setParams: (next: URLSearchParams) => setParams(filterParams(next)),
    to: (id: string) => '/app/library/' + id + suffix,
  }
}
export function useLibraryKey() {
  const { user } = useAuth()
  return ['library', user?.id, user?.role] as const
}
export function useLibraryQuery<T>(path: string, schema: z.ZodType<T>) {
  const account = useAccount()
  return useQuery({
    queryKey: [...useLibraryKey(), path],
    staleTime: 0,
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
  })
}
type Change = {
  path: string
  method: 'PATCH' | 'POST' | 'DELETE'
  schema?: z.ZodType
  json?: unknown
  body?: FormData
}
export function useChange() {
  const account = useAccount()
  const key = useLibraryKey()
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: ({ path, schema = z.undefined(), method, json, body }: Change) =>
      account.request(path, schema, { method, json, body }),
    onSettled: async (_data, error, command) => {
      const deleted =
        command.method === 'DELETE' &&
        (!error || (error instanceof ApiError && error.code === 'CLEANUP_PENDING'))
      if (deleted) client.removeQueries({ queryKey: [...key, command.path] })
      await client.invalidateQueries({
        queryKey: key,
        predicate: (q) => !deleted || q.queryKey.at(-1) !== command.path,
      })
    },
  })
}
export function useDownload(doc: DocumentInfo) {
  const account = useAccount()
  return useMutation({
    networkMode: 'always',
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      const path = '/documents/' + doc.id
      const { grant } = await account.request(
        path + '/download',
        z.object({ grant: z.string().min(1), expiresAt: z.iso.datetime() }),
      )
      return account.request(
        path + '/content',
        z
          .instanceof(Blob)
          .refine(
            (blob) => blob.size === doc.sizeBytes && blob.type.split(';', 1)[0] === doc.mimeType,
          ),
        { method: 'POST', json: { grant }, binary: true },
      )
    },
  })
}
export function useTagOptions() {
  const account = useAccount()
  return useInfiniteQuery({
    queryKey: [...useLibraryKey(), 'tag-options'],
    initialPageParam: 1,
    staleTime: 0,
    queryFn: ({ pageParam, signal }) =>
      account.request('/tags?limit=100&page=' + pageParam, tags, { signal }),
    getNextPageParam: ({ pagination: p }) => (p.page * p.limit < p.total ? p.page + 1 : undefined),
    select: (data) => [
      ...new Map(data.pages.flatMap((p) => p.items).map((t) => [t.id, t])).values(),
    ],
  })
}
