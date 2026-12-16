import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { due, mutation, post, timestamp, useRefresh, useScope } from './flashcard-data'

const rating = z.enum(['AGAIN', 'HARD', 'GOOD', 'EASY'])
const operation = z.strictObject({
  flashcardId: z.uuid(),
  requestKey: z.uuidv4(),
  expectedUpdatedAt: timestamp,
  rating,
  repeatOfReviewId: z.uuid().optional(),
})
const receipt = z.object({
  review: z.object({
    id: z.uuid(),
    flashcardId: z.uuid(),
    rating,
    reviewedAt: timestamp,
    nextDueAt: timestamp,
    updatedAt: timestamp,
  }),
  current: z.object({ updatedAt: timestamp, dueAt: timestamp }),
})
export type Rating = z.infer<typeof rating>
export type Receipt = z.infer<typeof receipt>
export type StudyCard = z.infer<typeof due>['items'][number] & {
  number: number
  repeatOfReviewId?: string
}
type Operation = z.infer<typeof operation>
const statusResult = z.object({ state: z.enum(['REPLAY', 'SUPERSEDED', 'UNAVAILABLE']) })

// The transient queue and both faces stay out of storage. Keep a fallback across
// route changes in this tab when storage is unavailable.
const memory = new Map<string, Operation>()
function restore(name: string) {
  try {
    const raw = sessionStorage.getItem(name)
    return {
      saved: memory.get(name) ?? (raw ? operation.parse(JSON.parse(raw)) : undefined),
      limited: false,
    }
  } catch {
    return { saved: memory.get(name), limited: true }
  }
}

export function hasPending(scope: ReturnType<typeof useScope>) {
  return !!restore(JSON.stringify([...scope, 'review'])).saved
}

export function useRating(onReceipt: (value: Receipt) => void) {
  const account = useAccount()
  const refresh = useRefresh()
  const name = JSON.stringify([...useScope(), 'review'])
  const [{ saved, limited }, setStorage] = useState(() => restore(name))
  const locked = useRef(false)
  const uncertain = useRef(!!saved)
  const [selected, select] = useState(saved)
  const [rejected, reject] = useState(false)
  function remember(value?: Operation) {
    if (value) memory.set(name, value)
    else memory.delete(name)
    try {
      if (value) sessionStorage.setItem(name, JSON.stringify(value))
      else sessionStorage.removeItem(name)
    } catch {
      setStorage({ saved, limited: true })
    }
  }
  const mutationState = useMutation({
    ...mutation,
    mutationFn: async ({ flashcardId, ...json }: Operation) => {
      const data = await account.request('/flashcards/' + flashcardId + '/reviews', receipt, {
        ...post,
        json,
        signal: AbortSignal.timeout(30000),
      })
      const { review, current } = data
      if (
        review.flashcardId !== flashcardId ||
        review.rating !== json.rating ||
        review.nextDueAt <= review.reviewedAt ||
        review.updatedAt <= json.expectedUpdatedAt ||
        current.updatedAt < review.updatedAt ||
        (current.updatedAt === review.updatedAt && current.dueAt !== review.nextDueAt)
      )
        throw new Error('Unexpected review receipt')
      return data
    },
  })
  const status = useMutation({
    ...mutation,
    mutationFn: ({ flashcardId, expectedUpdatedAt, requestKey }: Operation) =>
      account.request('/flashcards/review-status', statusResult, {
        ...post,
        json: { flashcardId, expectedUpdatedAt, requestKey },
        signal: AbortSignal.timeout(30000),
      }),
  })
  function checkStatus() {
    if (locked.current || !selected || rejected) return
    locked.current = true
    status.mutate(selected, {
      onSuccess({ state }) {
        if (state === 'REPLAY') return
        remember()
        reject(true)
        void refresh()
      },
      onSettled() {
        locked.current = false
      },
    })
  }
  function submit(input: Operation) {
    if (locked.current) return
    locked.current = true
    status.reset()
    select(input)
    remember(input)
    mutationState.mutate(input, {
      // Observer callbacks only run while this owner and occurrence are mounted.
      onSuccess(data) {
        remember()
        void refresh()
        onReceipt(data)
      },
      onError(error) {
        locked.current = false
        const denied =
          error instanceof ApiError &&
          error.status !== null &&
          [400, 401, 403, 404, 409, 429].includes(error.status)
        // A later rejection says nothing about an earlier lost response.
        if (!denied) uncertain.current = true
        if (!uncertain.current && error instanceof ApiError && error.status !== 401) {
          remember()
          reject(
            [
              'STALE_CARD',
              'CARD_NOT_DUE',
              'INVALID_REPEAT',
              'NOT_FOUND',
              'REVIEW_KEY_CONFLICT',
              'VALIDATION_ERROR',
            ].includes(error.code),
          )
        }
      },
    })
  }
  const error = status.error ?? mutationState.error
  return {
    limited,
    selected,
    rejected,
    busy: mutationState.isPending || status.isPending,
    error,
    reauthenticate: error instanceof ApiError && (error.status === 401 || error.status === 403),
    checked: status.data?.state,
    checkStatus:
      mutationState.error instanceof ApiError &&
      (mutationState.error.status === 404 || mutationState.error.status === 409)
        ? checkStatus
        : undefined,
    rate(c: StudyCard, value: Rating) {
      if (selected || locked.current) return
      submit({
        flashcardId: c.id,
        requestKey: crypto.randomUUID(),
        expectedUpdatedAt: c.updatedAt,
        rating: value,
        ...(c.repeatOfReviewId && { repeatOfReviewId: c.repeatOfReviewId }),
      })
    },
    retry() {
      if (selected && !rejected) submit(selected)
    },
  }
}

export function reviewError(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'NOT_FOUND':
        return 'Thẻ hoặc bộ thẻ không còn khả dụng.'
      case 'STALE_CARD':
        return 'Thẻ đã được sửa hoặc đánh giá ở nơi khác.'
      case 'INVALID_REPEAT':
        return 'Lượt học lại này đã hết hiệu lực.'
      case 'CARD_NOT_DUE':
        return 'Thẻ này chưa đến hạn ôn.'
      case 'REVIEW_KEY_CONFLICT':
        return 'Mã yêu cầu đã gắn với một đánh giá khác.'
      case 'VALIDATION_ERROR':
        return 'Dữ liệu đánh giá không hợp lệ.'
    }
    if (error.status === 401) return 'Phiên đã hết hạn. Tải lại trang để xác thực lại.'
    if (error.status === 403) return 'Bạn không còn quyền ôn thẻ này.'
    if (error.status === 429) return 'Có quá nhiều yêu cầu. Hãy đợi một lát rồi thử lại.'
    if (error.status === 409) return 'Có thay đổi đồng thời. Hãy thử lại với cùng mã.'
  }
  return 'Chưa xác nhận được kết quả. Đánh giá có thể đã được lưu.'
}
