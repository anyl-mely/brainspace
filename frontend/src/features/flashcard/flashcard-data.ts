import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAuth } from '../auth/auth.context'
import { useAccount } from '../auth/account.context'
import { normalizeLabel } from '../learning-path/path-data'

export const root = '/app/flashcards'
export const endpoint = '/flashcard-decks'
export const mutation = { retry: false, gcTime: 0, networkMode: 'always' } as const
export const post = { method: 'POST', retryUnauthorized: false } as const
export const timestamp = z.iso.datetime({ precision: 3 })
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[\p{Cs}\0]/u.test(s))
export const title = text(150)
const source = z.strictObject({
  sourceId: z.string().regex(/^S[1-9]\d{0,2}$/),
  page: z.int().positive().nullable(),
  excerpt: z.string().min(1).max(840),
})
const content = { front: text(500), back: text(2000) }
const topicLabel = z.string().transform(normalizeLabel).pipe(text(150))
export const cardInput = z.object({ ...content, topicLabel, topicId: z.uuid().optional() })
export type Editable = z.infer<typeof cardInput> & { source?: z.infer<typeof source> }
export const empty: Editable = { front: '', back: '', topicLabel: '' }
export function payload(c: Editable) {
  const { front, back, topicLabel, topicId } = cardInput.parse(c)
  return { front, back, ...(topicId ? { topicId } : { topicLabel }) }
}
export const preview = z.strictObject({
  title,
  documentId: z.uuid(),
  expectedUpdatedAt: timestamp,
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  cards: z
    .array(z.strictObject({ ...content, topicLabel, source }))
    .min(1)
    .max(50),
})
export type Preview = z.infer<typeof preview>
const named = z.object({ id: z.uuid(), title: z.string() })
const pagination = z.object({
  page: z.int().positive(),
  limit: z.int().positive().max(100),
  total: z.int().nonnegative(),
})
export const deck = named.extend({
  updatedAt: timestamp,
  createdAt: timestamp,
  cardCount: z.int().nonnegative(),
  document: named.nullable(),
})
export const listing = z.object({
  generationEnabled: z.boolean(),
  items: z.array(deck),
  pagination,
})
export const card = z.object({
  ...content,
  id: z.uuid(),
  updatedAt: timestamp,
  topic: z.object({ id: z.uuid(), label: text(150) }),
})
export const detail = deck.extend({ cards: z.array(card), pagination })
export const due = z.object({
  asOf: timestamp,
  items: z.array(card.extend({ deck: named, dueAt: timestamp })).max(100),
  pagination,
})
export type Card = z.infer<typeof card>
export function message(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'AI_UNAVAILABLE':
        return 'Chưa thể tạo thẻ bằng AI. Bạn có thể tạo thủ công.'
      case 'AI_INVALID_RESPONSE':
        return 'Không nhận được đủ thẻ hợp lệ, khác nhau và có nguồn. Chưa lưu bộ thẻ.'
      case 'UPSTREAM_TIMEOUT':
        return 'Đã hết thời gian tạo thẻ. Chưa lưu bộ thẻ.'
      case 'AI_QUOTA_EXCEEDED':
        return 'Bạn đã hết lượt AI hôm nay. Hạn mức được đặt lại lúc 0 giờ UTC.'
      case 'RATE_LIMITED':
        return 'Có quá nhiều yêu cầu. Hãy đợi một lát.'
      case 'SOURCE_CHANGED':
      case 'INDEX_NOT_READY':
        return 'Tài liệu đã thay đổi hoặc chưa sẵn sàng. Hãy chọn lại nguồn.'
      case 'NETWORK_ERROR':
        return 'Mất kết nối. Hãy kiểm tra kết quả trước khi thao tác tiếp.'
      case 'VALIDATION_ERROR':
        return 'Kiểm tra tên bộ thẻ, nội dung và chủ đề của từng thẻ.'
    }
    if (error.status === 401) return 'Phiên đã hết hạn. Hãy đăng nhập lại.'
    if (error.status === 403 || error.status === 404)
      return 'Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập.'
    if (error.status === 409)
      return 'Dữ liệu đã thay đổi hoặc yêu cầu đã được tiếp nhận. Hãy kiểm tra lại.'
    if (error.status === 503) return 'Dịch vụ tạm thời không khả dụng.'
  }
  return 'Không thể hoàn tất thao tác. Hãy kiểm tra lại dữ liệu.'
}
export function useScope() {
  const { user } = useAuth()
  return ['flashcards', user?.id, user?.role] as const
}
export function useUpdates() {
  const client = useQueryClient()
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('brainspace-flashcards')
    channel.onmessage = () => void client.invalidateQueries({ queryKey: ['flashcards'] })
    return () => channel.close()
  }, [client])
}
export function useRead<T>(path: string, schema: z.ZodType<T>, enabled = true, poll = false) {
  const account = useAccount()
  return useQuery({
    ...mutation,
    enabled,
    queryKey: [...useScope(), path],
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: path.startsWith('/flashcards/due'),
    refetchInterval: poll ? 15000 : false,
  })
}
export function useRefresh() {
  const client = useQueryClient()
  const scope = useScope()
  return async () => {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('brainspace-flashcards')
      channel.postMessage('refresh')
      channel.close()
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: scope }),
      client.invalidateQueries({ queryKey: ['learning-path', scope[1], scope[2]] }),
    ])
  }
}

export async function receiptId(owner: string, key: string, parent?: string) {
  const input = JSON.stringify(['flashcard-create/v1', owner, parent, key])
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)),
    0,
    16,
  )
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const s = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}
// Store only an in-flight key, never the draft, source or credentials.
function pending(name: string) {
  try {
    return z.uuidv4().safeParse(sessionStorage.getItem(name)).data
  } catch {
    return undefined
  }
}
export function useCreate(onSaved: (id: string) => void, parent?: string) {
  const scope = useScope()
  const name = JSON.stringify([...scope, parent, 'create'])
  const [{ key, unresolved }, setAttempt] = useState(() => {
    const stored = pending(name)
    return { key: stored ?? crypto.randomUUID(), unresolved: !!stored }
  })
  const active = useRef(false)
  const account = useAccount()
  const refresh = useRefresh()
  function remember(value?: string) {
    try {
      if (value) sessionStorage.setItem(name, value)
      else if (sessionStorage.getItem(name) === key) sessionStorage.removeItem(name)
    } catch {
      /* in-memory receipt until unmount */
    }
  }
  const action = useMutation({
    ...mutation,
    mutationFn: async (data: object | null) => {
      const id = await receiptId(scope[1]!, key, parent)
      if (data === null) {
        const filter = '?receiptId=' + id
        const rows = parent
          ? (await account.request(endpoint + '/' + parent + filter, detail)).cards
          : (await account.request(endpoint + filter, listing)).items
        return rows.some((r) => r.id === id) ? id : null
      }
      remember(key)
      const options = { ...post, json: { ...data, requestKey: key } }
      const saved = parent
        ? await account.request(endpoint + '/' + parent + '/cards', card, options)
        : await account.request(endpoint, deck, options)
      if (saved.id !== id) throw Error('Receipt mismatch')
      return saved.id
    },
    onSuccess: async (id) => {
      // A lookup can race a commit. Preserve the key across reloads until
      // a successful write or a matching receipt resolves that uncertainty.
      if (id) {
        remember()
        await refresh()
      }
    },
    onError: async (err, data) => {
      if (data === null) return
      const changed =
        err instanceof ApiError &&
        ['SOURCE_CHANGED', 'INDEX_NOT_READY', 'NOT_FOUND'].includes(err.code)
      const rejected =
        err instanceof ApiError &&
        err.status !== null &&
        err.status >= 400 &&
        err.status < 500 &&
        ![408, 409].includes(err.status)
      // A rejection only rules out this POST. An earlier POST can still commit.
      if (!unresolved && (changed || rejected)) remember()
      else setAttempt({ key, unresolved: true })
      if (changed) await refresh()
    },
    onSettled: () => {
      active.current = false
    },
  })
  // An empty lookup allows an explicit retry with the same key, without resolving it.
  const absent = action.data === null
  const uncertain = unresolved && !absent
  function submit(data: object | null) {
    if (active.current || (uncertain && data !== null)) return
    active.current = true
    action.mutate(data, {
      onSuccess: (id) => {
        if (id) {
          setAttempt({ key: crypto.randomUUID(), unresolved: false })
          onSaved(id)
        }
      },
    })
  }
  return {
    submit,
    uncertain,
    busy: action.isPending,
    error: action.error,
    absent,
  }
}
