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
  READY: 'Đã sẵn sàng',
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
  indexing: z.boolean().default(false),
  indexingBusy: z.boolean().default(false),
  indexingAvailable: z.boolean().default(false),
  chunkCount: z.int().nonnegative().default(0),
  processingAttempts: z.int().nonnegative().default(0),
  failureCode: z.string().nullable().default(null),
  canRetry: z.boolean().default(false),
  tags: z.array(tag),
})
export const detail = summary.extend({ extractedText: z.string().nullable() })
export type DocumentInfo = z.infer<typeof summary>
export type DocumentDetail = z.infer<typeof detail>
export const indexAccepted = z.object({ id: z.uuid(), status: z.literal('PROCESSING') })
export function needsPolling(doc: DocumentInfo) {
  return (
    doc.status === 'UPLOADED' ||
    (doc.status === 'PROCESSING' && (doc.chunkCount === 0 || doc.indexing))
  )
}
export function processingError(code: string | null) {
  switch (code) {
    case 'UNSUPPORTED_SCANNED_PDF':
      return 'Không tìm thấy văn bản trong PDF. Hãy tải lên bản có thể chọn và sao chép chữ.'
    case 'INVALID_PDF':
      return 'Không đọc được PDF. Hãy kiểm tra tệp và gỡ mật khẩu trước khi tải lên.'
    case 'INVALID_TEXT_CONTENT':
    case 'INVALID_TEXT_ENCODING':
    case 'EMPTY_DOCUMENT':
      return 'Hãy lưu tệp dưới dạng TXT UTF-8 có nội dung và tải lên lại.'
    case 'CHUNK_LIMIT_EXCEEDED':
    case 'TEXT_LIMIT_EXCEEDED':
      return 'Văn bản quá dài để xử lý. Hãy chia tài liệu thành các tệp ngắn hơn.'
    case 'STORAGE_UNAVAILABLE':
      return 'Chưa đọc được tệp gốc. Vui lòng thử lại sau.'
    case 'PROCESSING_TIMEOUT':
      return 'Quá trình trích xuất đã hết thời gian chờ.'
    case 'EMBEDDING_FAILED':
      return 'Chưa thể lập chỉ mục. Văn bản đã trích xuất vẫn được giữ lại.'
    default:
      return 'Chưa thể xử lý tài liệu này.'
  }
}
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
    if (error.code === 'AI_UNAVAILABLE')
      return 'AI hiện không khả dụng. Bạn vẫn có thể sử dụng thư viện.'
    if (error.code === 'INDEX_SOURCE_INVALID')
      return 'Văn bản và các đoạn trích không khớp. Bạn vẫn có thể tải tệp gốc.'
    if (error.code === 'INDEX_NOT_AVAILABLE')
      return 'Tài liệu đã thay đổi hoặc chưa thể lập chỉ mục. Hãy kiểm tra lại trước khi xác nhận.'
    if (error.code === 'PROCESSING_LIMIT_REACHED') return 'Đã hết lượt xử lý tài liệu này.'
    if (error.code === 'DOCUMENT_NOT_FAILED') return 'Trạng thái tài liệu đã thay đổi.'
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
export function useLibraryQuery<T>(
  path: string,
  schema: z.ZodType<T>,
  pending?: (data: NoInfer<T>) => boolean,
) {
  const account = useAccount()
  return useQuery<T>({
    queryKey: [...useLibraryKey(), path],
    staleTime: 0,
    refetchInterval: ({ state }) =>
      state.status === 'success' && state.data && pending?.(state.data) ? 3000 : false,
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
      if (deleted && command.path.startsWith('/documents/')) {
        await client.invalidateQueries({ queryKey: ['flashcards'] })
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel('brainspace-flashcards')
          channel.postMessage('refresh')
          channel.close()
        }
        client.removeQueries({ queryKey: ['tutor'], type: 'inactive' })
        await client.invalidateQueries({ queryKey: ['tutor'] })
        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel('brainspace-tutor')
          channel.postMessage('refresh')
          channel.close()
        }
      }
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
