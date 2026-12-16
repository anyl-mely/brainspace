import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { levelSchema } from '../course/course-data'
import { label, mutation, questionFields, text, useScope } from './quiz-data'

export const attempts = '/quiz-attempts/'
const count = z.int().min(1).max(20)
const stamp = z.iso.datetime({ precision: 3 })
const meta = {
  id: z.uuid(),
  quizId: z.uuid().nullable(),
  title: text(150),
  difficulty: levelSchema,
  createdAt: stamp,
}
const question = {
  questionKey: z.uuid(),
  prompt: questionFields.prompt,
  options: questionFields.options,
  topic: z.strictObject({ id: z.uuid(), label }),
}
const distinct = (items: { questionKey: string }[]) =>
  new Set(items.map((q) => q.questionKey)).size === items.length
const player = z
  .strictObject({
    ...meta,
    status: z.literal('IN_PROGRESS'),
    questionCount: count,
    questions: z.array(z.strictObject(question)).min(1).max(20).refine(distinct),
  })
  .refine((a) => a.questions.length === a.questionCount)
const summaryFields = {
  ...meta,
  status: z.literal('SUBMITTED'),
  totalQuestions: count,
  correctCount: z.int().nonnegative(),
  unansweredCount: z.int().nonnegative(),
  submittedAt: stamp,
  score: z.number().min(0).max(100),
}
const summary = z
  .strictObject(summaryFields)
  .refine(
    (a) =>
      a.submittedAt >= a.createdAt &&
      a.correctCount + a.unansweredCount <= a.totalQuestions &&
      a.score === (a.correctCount / a.totalQuestions) * 100,
  )
export const historyPath = '/quiz-attempts'
export const historyUrl = '/app' + historyPath
export const historyKey = (scope: ReturnType<typeof useScope>) =>
  ['quiz-history', scope[1], scope[2]] as const
export const resultKey = (scope: ReturnType<typeof useScope>, id: string) =>
  ['quiz-results', scope[1], scope[2], id] as const
export const historySchema = (page: number, limit: number) =>
  z
    .strictObject({
      items: z.array(summary).max(limit),
      pagination: z.strictObject({
        page: z.literal(page),
        limit: z.literal(limit),
        total: z.int().nonnegative(),
      }),
    })
    .refine(
      ({ items, pagination }) =>
        items.length === Math.max(0, Math.min(limit, pagination.total - (page - 1) * limit)) &&
        new Set(items.map((a) => a.id)).size === items.length,
    )

const result = summary
  .safeExtend({
    questions: z
      .array(
        z.strictObject({
          ...question,
          selectedIndex: questionFields.correctIndex.nullable(),
          correctIndex: questionFields.correctIndex,
          explanation: questionFields.explanation,
          isCorrect: z.boolean(),
        }),
      )
      .min(1)
      .max(20)
      .refine(distinct),
  })
  .refine(
    (a) =>
      a.questions.length === a.totalQuestions &&
      a.questions.filter((q) => q.isCorrect).length === a.correctCount &&
      a.questions.filter((q) => q.selectedIndex === null).length === a.unansweredCount &&
      a.questions.every((q) => q.isCorrect === (q.selectedIndex === q.correctIndex)),
  )
export type Player = z.output<typeof player>
export type FullResult = z.output<typeof result>
export type Result = z.output<typeof summary>
export function fullAttemptSchema(id: string, source?: Player) {
  return z
    .discriminatedUnion('status', [player, result])
    .refine(
      (a) =>
        a.id === id &&
        (!source ||
          (source.createdAt === a.createdAt &&
            source.questions.length === a.questions.length &&
            source.questions.every((q, i) => q.questionKey === a.questions[i].questionKey))),
    )
}
// Player never retains solutions in its query cache.
export function attemptSchema(id: string, source?: Player) {
  return fullAttemptSchema(id, source).transform((a) => {
    if (a.status === 'IN_PROGRESS') return a
    return {
      id: a.id,
      status: a.status,
      quizId: a.quizId,
      title: a.title,
      difficulty: a.difficulty,
      createdAt: a.createdAt,
      submittedAt: a.submittedAt,
      score: a.score,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      unansweredCount: a.unansweredCount,
    }
  })
}
export const attemptKey = (scope: ReturnType<typeof useScope>, id: string) =>
  ['quiz-attempts', scope[1], scope[2], id] as const
export const denied = (e: unknown) =>
  e instanceof ApiError && (e.status === 401 || e.status === 403)
export function attemptError(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 401) return 'Phiên đã hết hạn. Vui lòng xác thực lại.'
    if (e.status === 403) return 'Bạn không có quyền thực hiện thao tác này.'
    if (e.status === 404) return 'Không tìm thấy lượt làm bài hoặc bài kiểm tra.'
    if (e.code === 'ATTEMPT_NOT_SUBMITTED') return 'Bạn cần nộp bài trước khi luyện lại.'
    if (e.code === 'NO_WRONG_QUESTIONS') return 'Bạn đã trả lời đúng tất cả các câu.'
    if (e.code === 'INVALID_ATTEMPT')
      return 'Dữ liệu bài làm không hợp lệ. Vui lòng liên hệ hỗ trợ.'
    if (e.status === 409) return 'Có thay đổi đồng thời. Hãy kiểm tra lại trạng thái.'
    if (e.status === 429) return 'Quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.'
    if (e.status === 400) return 'Dữ liệu gửi lên không hợp lệ.'
    if (e.code === 'INVALID_RESPONSE') return 'Phản hồi không hợp lệ. Hãy kiểm tra lại trạng thái.'
  }
  return 'Chưa nhận được phản hồi hợp lệ. Hãy kiểm tra kết nối và thử lại.'
}

// Keep only UUIDs, including across unmounts when storage is blocked.
const fallback = new Map<string, Record<string, string>>()
const markers = z.record(z.uuid(), z.uuid())
function restore(name: string) {
  const memory = fallback.get(name) ?? {}
  try {
    const raw = sessionStorage.getItem(name)
    return {
      values: fallback.get(name) ?? (raw ? markers.parse(JSON.parse(raw)) : {}),
      limited: false,
    }
  } catch {
    return { values: memory, limited: true }
  }
}
export function useMarkers(operation: 'start' | 'submit' | 'retry') {
  const name = JSON.stringify([...useScope(), 'attempt', operation])
  const [state, set] = useState(() => restore(name))
  function remember(id: string, key?: string) {
    const current = restore(name)
    const values = { ...current.values }
    if (key) values[id] = key
    else delete values[id]
    try {
      if (current.limited) {
        fallback.set(name, values)
        set({ values, limited: true })
        return
      }
      if (Object.keys(values).length) sessionStorage.setItem(name, JSON.stringify(values))
      else sessionStorage.removeItem(name)
      fallback.delete(name)
      set({ values, limited: false })
    } catch {
      fallback.set(name, values)
      set({ values, limited: true })
    }
  }
  return { ...state, remember }
}

// The synchronous guard also covers the digest before fetch. Await the actual
// mutation rather than depending on a per-call observer during remount.
export function useAttemptAction<T>() {
  const active = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  useEffect(() => () => active.current?.abort(), [])
  const { mutateAsync } = useMutation({
    ...mutation,
    mutationFn: (request: () => Promise<T>) => request(),
  })
  async function run(request: (signal: AbortSignal) => Promise<T>, complete: (data: T) => void) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])
      const data = await mutateAsync(() => request(signal))
      signal.throwIfAborted()
      complete(data)
    } catch (e) {
      if (!controller.signal.aborted) setError(e)
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setBusy(false)
      }
    }
  }
  return { busy, error, run }
}
