import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { useAuth } from '../auth/auth.context'
import { useAccount } from '../auth/account.context'
import { ApiError } from '../../lib/api/api-error'

const document = z.strictObject({ id: z.uuid(), title: z.string() })
const summary = z.strictObject({
  id: z.uuid(),
  title: z.string(),
  document: document.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export const conversation = summary.extend({ canSend: z.boolean() })
const pagination = z.strictObject({
  page: z.int().positive(),
  limit: z.int().positive(),
  total: z.int().nonnegative(),
})
export const conversations = z.strictObject({ items: z.array(summary), pagination })
const citation = z.strictObject({
  documentId: z.uuid(),
  chunkId: z.uuid(),
  quote: z.string().min(1).max(240),
  page: z.int().positive().nullable(),
})
export const source = citation.extend({
  content: z.string().min(1),
  suggestedQuestion: z.string().min(1).max(1000),
})
const fields = { id: z.uuid(), body: z.string(), createdAt: z.iso.datetime() }
const user = z.strictObject({
  ...fields,
  sender: z.literal('USER'),
  status: z.null(),
  citations: z.array(citation).length(0),
})
const assistant = z
  .strictObject({
    ...fields,
    sender: z.literal('ASSISTANT'),
    status: z.enum(['answered', 'insufficient', 'unavailable']),
    citations: z.array(citation).max(3),
  })
  .refine((m) => (m.status === 'answered') === m.citations.length > 0)
export const pair = z.strictObject({ user, assistant })
export const history = z.strictObject({
  items: z.array(z.union([user, assistant])),
  pagination,
  nextBefore: z.uuid().nullable(),
  sourceAvailable: z.boolean(),
})
export type Conversation = z.output<typeof summary>
export type Answer = z.output<typeof assistant>
export const question = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((s) => s.length <= 1000 && !/[\p{Cs}\0]/u.test(s))
export const title = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .refine((s) => !/[\p{Cs}\0]/u.test(s))
export const tutorRead = {
  gcTime: 0,
  staleTime: 0,
  retry: false,
  refetchOnWindowFocus: true,
  networkMode: 'always',
} as const
export const tutorWrite = { gcTime: 0, retry: false, networkMode: 'always' } as const
export const writeOptions = { retryUnauthorized: false, method: 'POST' } as const
// Same UUIDv8 as the server. Compare IDs even when two tabs ask identical questions.
export async function receipt(id: string, key: string) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(id.toLowerCase() + ':' + key),
  )
  const bytes = new Uint8Array(hash, 0, 16)
  bytes[6] = (bytes[6]! & 15) | 128
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}
export function useTutorKey() {
  const { user } = useAuth()
  return ['tutor', user?.id, user?.role] as const
}
export function useTutorRead<T>(path: string, schema: z.ZodType<T>, refresh = false) {
  const account = useAccount()
  return useQuery({
    ...tutorRead,
    queryKey: [...useTutorKey(), path],
    refetchInterval: refresh ? 15000 : false,
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
  })
}
export function useTutorUpdates() {
  const client = useQueryClient()
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('brainspace-tutor')
    channel.onmessage = () => {
      void client.invalidateQueries({ queryKey: ['tutor'] })
    }
    return () => channel.close()
  }, [client])
}
export function tutorError(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'AI_UNAVAILABLE':
        return 'Gia sư AI đang tắt hoặc chưa sẵn sàng. Bạn vẫn có thể đọc lịch sử.'
      case 'SOURCE_UNAVAILABLE':
      case 'INDEX_NOT_READY':
        return 'Nguồn không còn khả dụng. Hãy kiểm tra tài liệu trong Thư viện.'
      case 'AI_QUOTA_EXCEEDED':
        return 'Bạn đã hết lượt hôm nay. Hạn mức được đặt lại lúc 0 giờ UTC.'
      case 'RATE_LIMITED':
        return 'Có quá nhiều yêu cầu cùng lúc. Hãy đợi một lát rồi thử lại.'
      case 'AI_INVALID_RESPONSE':
        return 'BrainSpace không thể xác minh phản hồi của AI nên chưa lưu lượt hỏi này.'
      case 'UPSTREAM_TIMEOUT':
        return 'Gia sư phản hồi quá lâu. Bạn có thể thử lại.'
      case 'NETWORK_ERROR':
        return 'Mất kết nối. Hãy kiểm tra mạng.'
      case 'CONFLICT':
        return 'Yêu cầu này đã được tiếp nhận. Hãy kiểm tra lịch sử.'
    }
    if (error.status === 401) return 'Phiên đã hết hạn. Kiểm tra lại phiên trước khi gửi.'
    if (error.status === 403) return 'Bạn không có quyền truy cập.'
    if (error.status === 404) return 'Không tìm thấy hội thoại hoặc nguồn của bạn.'
    if (error.status === 503)
      return 'Gia sư tạm thời không xử lý được yêu cầu. Hãy đợi một lát rồi thử lại.'
  }
  return 'Không thể hoàn tất yêu cầu. Hãy thử lại.'
}
