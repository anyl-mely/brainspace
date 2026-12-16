import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { normalizeLabel } from '../learning-path/path-data'
import { levelSchema, pageOf } from '../course/course-data'

const docSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.string(),
  createdAt: z.iso.datetime(),
  chunkCount: z.int().nonnegative(),
  updatedAt: z.iso.datetime({ precision: 3 }),
})
export function useDocument(id?: string) {
  return useRead('/documents/' + id, docSchema, !!id, true)
}
export function eligible(
  doc: { status: string; createdAt: string; chunkCount: number },
  from?: string,
) {
  return (
    doc.status === 'READY' &&
    doc.chunkCount > 0 &&
    (!from || Date.parse(doc.createdAt) >= Date.parse(from))
  )
}
export type Doc = z.infer<typeof docSchema>
export const root = '/app/quizzes'
export const endpoint = '/quizzes'
export const mutation = { retry: false, gcTime: 0, networkMode: 'always' } as const
export const post = { method: 'POST', retryUnauthorized: false } as const
const stamp = z.iso.datetime({ precision: 3 })
export const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((s) => !/[\p{Cs}\0]/u.test(s))
export const normalized = (s: string) => normalizeLabel(s).toLowerCase()
export const label = text(150)
  .transform(normalizeLabel)
  .pipe(text(150))
  .refine((s) => s.toLowerCase().length <= 150)
const source = z.strictObject({
  sourceId: z.string().regex(/^S[1-9]\d{0,2}$/),
  page: z.int().positive().nullable(),
  excerpt: text(840),
})
export const questionFields = {
  prompt: text(500),
  options: z
    .array(text(300))
    .length(4)
    .refine((a) => new Set(a.map(normalized)).size === 4),
  correctIndex: z.int().min(0).max(3),
  explanation: text(2000),
}
const meta = { title: text(150), difficulty: levelSchema }
export const summary = z.strictObject({
  ...meta,
  id: z.uuid(),
  createdAt: stamp,
  updatedAt: stamp,
  questionCount: z.int().min(1).max(20),
  document: z.strictObject({ id: z.uuid(), title: z.string() }).nullable(),
})
export type Summary = z.infer<typeof summary>
export const listing = pageOf(summary).extend({
  generationEnabled: z.boolean(),
  generationFrom: z.iso.datetime().optional(),
})
const different = (a: { prompt: string }[]) =>
  new Set(a.map((q) => normalized(q.prompt))).size === a.length
const question = z.strictObject({
  ...questionFields,
  id: z.uuid(),
  topic: z.strictObject({ id: z.uuid(), label }),
})
export const detail = summary
  .extend({ questions: z.array(question).min(1).max(20).refine(different) })
  .refine((d) => d.questionCount === d.questions.length)
export type Detail = z.infer<typeof detail>
export const preview = z.strictObject({
  ...meta,
  documentId: z.uuid(),
  expectedUpdatedAt: stamp,
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  questions: z
    .array(z.strictObject({ ...questionFields, topicLabel: label, source }))
    .min(1)
    .max(20)
    .refine(different),
})
export type Preview = z.infer<typeof preview>
export type Editable = {
  id?: string
  prompt: string
  options: string[]
  correctIndex: number | null
  explanation: string
  topicLabel: string
  topicId?: string
  source?: z.infer<typeof source>
}
export const empty = (): Editable => ({
  prompt: '',
  options: ['', '', '', ''],
  correctIndex: null,
  explanation: '',
  topicLabel: '',
})
export const letters = ['A', 'B', 'C', 'D']
export function errors(q: Editable, rows: Editable[]) {
  const options = q.options.map((v, i) =>
    !text(300).safeParse(v).success
      ? 'Nhập lựa chọn từ 1 đến 300 ký tự.'
      : q.options.some((s, j) => i !== j && normalized(v) === normalized(s))
        ? 'Lựa chọn bị trùng.'
        : '',
  )
  const prompt = !text(500).safeParse(q.prompt).success
    ? 'Nhập câu hỏi từ 1 đến 500 ký tự.'
    : rows.some((r) => q !== r && normalized(r.prompt) === normalized(q.prompt))
      ? 'Nội dung trùng với câu khác.'
      : ''
  const explanation = !text(2000).safeParse(q.explanation).success
  const topic = !label.safeParse(q.topicLabel).success
  const answer = !questionFields.correctIndex.safeParse(q.correctIndex).success
  return {
    prompt,
    options,
    answer,
    explanation,
    topic,
    invalid: !!prompt || options.some(Boolean) || answer || explanation || topic,
  }
}
export function payload(q: Editable) {
  const { id, prompt, options, correctIndex, explanation, topicId, topicLabel } = q
  return {
    ...(id && { id }),
    prompt: prompt.trim(),
    options: options.map((v) => v.trim()),
    correctIndex,
    explanation: explanation.trim(),
    ...(topicId ? { topicId } : { topicLabel: normalizeLabel(topicLabel) }),
  }
}
export function message(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'AI_UNAVAILABLE':
        return 'Tạo bằng AI đang tắt. Bạn vẫn có thể tự soạn bài.'
      case 'AI_INVALID_RESPONSE':
        return 'AI chưa tạo đủ câu hợp lệ, khác nhau và có nguồn. Chưa lưu bài kiểm tra.'
      case 'UPSTREAM_TIMEOUT':
        return 'Đã hết thời gian tạo câu hỏi. Chưa lưu bài kiểm tra.'
      case 'AI_QUOTA_EXCEEDED':
        return 'Bạn đã hết lượt AI hôm nay. Hạn mức được đặt lại lúc 0 giờ UTC.'
      case 'RATE_LIMITED':
        return 'Quá nhiều yêu cầu. Hãy chờ một lát.'
      case 'SOURCE_CHANGED':
      case 'INDEX_NOT_READY':
        return 'Tài liệu đã thay đổi hoặc chưa sẵn sàng. Hãy chọn lại nguồn và tạo bản nháp mới.'
      case 'NETWORK_ERROR':
        return 'Mất kết nối. Hãy kiểm tra kết quả trước khi thử lại.'
      case 'VALIDATION_ERROR':
        return 'Kiểm tra tên bài, chủ đề và nội dung từng câu hỏi.'
    }
    if (error.status === 401) return 'Phiên đã hết hạn. Hãy đăng nhập lại.'
    if (error.status === 403 || error.status === 404)
      return 'Không tìm thấy dữ liệu hoặc bạn không có quyền truy cập.'
    if (error.status === 409) return 'Dữ liệu đã thay đổi hoặc yêu cầu đã được tiếp nhận.'
    if (error.status === 503) return 'Dịch vụ tạm thời không khả dụng. Hãy thử lại sau.'
  }
  return 'Không thể hoàn tất thao tác. Hãy kiểm tra lại dữ liệu.'
}
export function useScope() {
  const { user } = useAuth()
  return ['quizzes', user?.id, user?.role] as const
}
export function useRead<T>(path: string, schema: z.ZodType<T>, enabled = true, poll = false) {
  const account = useAccount()
  return useQuery({
    ...mutation,
    queryKey: [...useScope(), path],
    enabled,
    queryFn: ({ signal }) => account.request(path, schema, { signal }),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: poll,
    refetchInterval: poll ? 15000 : false,
  })
}
export function useRefresh() {
  const client = useQueryClient()
  const scope = useScope()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: scope }),
      client.invalidateQueries({ queryKey: ['learning-path', scope[1], scope[2]] }),
    ])
}

export async function receiptId(owner: string, key: string) {
  return quizReceipt(['quiz-create/v1', owner, key])
}
export async function quizReceipt(parts: string[]) {
  const input = JSON.stringify(parts)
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
function pending(name: string) {
  try {
    return { stored: z.uuidv4().safeParse(sessionStorage.getItem(name)).data, blocked: false }
  } catch {
    return { stored: undefined, blocked: true }
  }
}
// F-01: an empty lookup permits a deliberate same-key retry. It cannot settle
// the first POST, even if the next POST is rejected with a definitive 4xx.
export function useSave(id: string | undefined) {
  const scope = useScope()
  const name = JSON.stringify([...scope, 'create'])
  const [initial] = useState(() => pending(name))
  const [key] = useState(() => initial.stored ?? crypto.randomUUID())
  const [blocked, setBlocked] = useState(initial.blocked)
  const [unresolved, setUnresolved] = useState(!id && !!initial.stored)
  const account = useAccount()
  const refresh = useRefresh()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function remember(value?: string) {
    try {
      if (value) sessionStorage.setItem(name, value)
      else if (sessionStorage.getItem(name) === key) sessionStorage.removeItem(name)
    } catch {
      setBlocked(true)
    }
  }
  const action = useMutation({
    ...mutation,
    mutationFn: async ({ data, signal }: { data: object | null; signal: AbortSignal }) => {
      signal.throwIfAborted()
      if (id)
        return (
          await account.request(endpoint + '/' + id, summary, {
            method: 'PATCH',
            retryUnauthorized: false,
            json: data,
            signal,
          })
        ).id
      const expected = await receiptId(scope[1]!, key)
      signal.throwIfAborted()
      if (data === null) {
        try {
          const found = await account.request(endpoint + '/' + expected, detail, { signal })
          if (found.id !== expected) throw Error('Receipt mismatch')
          return expected
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) return null
          throw e
        }
      }
      remember(key)
      const saved = await account.request(endpoint, summary, {
        ...post,
        json: { ...data, requestKey: key },
        signal,
      })
      if (saved.id !== expected) throw Error('Receipt mismatch')
      return saved.id
    },
    onError: (err, { data, signal }) => {
      if (signal.aborted || id || !data) return
      const rejected =
        err instanceof ApiError &&
        err.status !== null &&
        err.status >= 400 &&
        err.status < 500 &&
        (![408, 409].includes(err.status) ||
          ['SOURCE_CHANGED', 'INDEX_NOT_READY'].includes(err.code))
      if (!unresolved && rejected) remember()
      else setUnresolved(true)
    },
    onSettled: () => {
      active.current = null
    },
  })
  const absent = action.data === null
  const uncertain = unresolved && !absent
  function submit(data: object | null, onSaved: (id: string) => void) {
    if (active.current || (!id && uncertain && data)) return
    const controller = new AbortController()
    active.current = controller
    action.mutate(
      { data, signal: controller.signal },
      {
        onSuccess: (saved) => {
          if (saved && !controller.signal.aborted) {
            if (!id) remember()
            onSaved(saved)
            void refresh()
          }
        },
      },
    )
  }
  return {
    submit,
    reset: action.reset,
    uncertain,
    absent,
    blocked: !id && blocked,
    error: action.error,
    busy: action.isPending,
  }
}
