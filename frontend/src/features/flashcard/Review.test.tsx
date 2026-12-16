// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'
import { root } from './flashcard-data'
import type { Rating } from './review-data'

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const stamp = '2026-12-16T00:00:00.000Z'
const ok = (data: unknown) => Response.json({ success: true, data })
const fail = (status: number, code: string) =>
  Response.json({ success: false, error: { code, message: 'private debug' } }, { status })
const button = (name: RegExp) => screen.getByRole('button', { name })
const flip = () => fireEvent.click(button(/Lật thẻ/))
const click = (name: RegExp) => fireEvent.click(button(name))
const path = root + '/review'

type Input = {
  requestKey: string
  expectedUpdatedAt: string
  rating: Rating
  repeatOfReviewId?: string
}
function setup(count = 1) {
  const owner = crypto.randomUUID()
  const account = {
    id: owner,
    displayName: 'An',
    email: 'an@example.test',
    role: 'STUDENT',
    status: 'ACTIVE',
    emailVerifiedAt: stamp,
    createdAt: stamp,
    updatedAt: stamp,
    bio: null,
    avatarUrl: null,
    preferences: {},
  }
  const cards = Array.from({ length: count }, (_, n) => ({
    id: id(n),
    deck: { id: id(77), title: 'Bộ số' },
    topic: { id: id(78), label: 'Số đếm' },
    front: 'Câu ' + n,
    back: 'Đáp án riêng ' + n,
    updatedAt: stamp,
    dueAt: stamp,
  }))
  const refresh = vi.fn(() => ok({ user: account, accessToken: 'fixture' }))
  const calls: Input[] = []
  const reads: string[] = []
  const state = {
    account,
    refresh,
    calls,
    reads,
    cards,
    respond: undefined as undefined | (() => Response | Promise<Response>),
    later: false,
    status: 'REPLAY',
  }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      if (url.pathname.endsWith('/auth/refresh')) return refresh()
      if (url.pathname.endsWith('/users/me')) return ok(account)
      if (url.pathname.endsWith('/flashcards/due')) {
        reads.push(url.search)
        const limit = Number(url.searchParams.get('limit') ?? 20)
        return ok({
          asOf: stamp,
          items: state.cards.slice(0, limit),
          pagination: { page: 1, limit, total: state.cards.length },
        })
      }
      if (url.pathname.endsWith('/review-status')) return ok({ state: state.status })
      if (url.pathname.endsWith('/reviews')) {
        const flashcardId = url.pathname.split('/').at(-2)
        const body = JSON.parse(String(init.body)) as Input
        calls.push(body)
        if (state.respond) return state.respond()
        state.cards = state.cards.filter((c) => c.id !== flashcardId)
        const updatedAt = new Date(Date.parse(stamp) + calls.length).toISOString()
        const nextDueAt = '2026-12-19T00:00:00.000Z'
        const review = {
          id: id(100 + calls.length),
          flashcardId,
          rating: body.rating,
          updatedAt,
          reviewedAt: stamp,
          nextDueAt,
        }
        return ok({
          review,
          current: { updatedAt: state.later ? nextDueAt : updatedAt, dueAt: nextDueAt },
        })
      }
      return fail(404, 'NOT_FOUND')
    }),
  )
  return state
}
function mount() {
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] })
  const ui = render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { ...ui, router }
}
// A restored turn can render before useMutation subscribes. Flush the auth
// update and its effects before submitting an immediately resolved replay.
async function remount() {
  await act(async () => {
    mount()
  })
}
function deferReview(state: ReturnType<typeof setup>) {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    finish = resolve
  })
  state.respond = () => pending
  return (response: Response) => act(async () => finish(response))
}
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  sessionStorage.clear()
})
it('hides answers until keyboard reveal, cycles one card twice and counts one completion', async () => {
  const state = setup()
  const user = userEvent.setup()
  mount()
  await screen.findByText('Câu 0')
  expect(screen.queryByText('Đáp án riêng 0')).toBeNull()
  expect(screen.queryByRole('button', { name: /Again/ })).toBeNull()
  button(/Lật thẻ/).focus()
  await user.keyboard('{Enter}')
  for (const name of [
    /Học lại.*Again.*Cuối phiên/,
    /Khó.*Hard.*1 ngày/,
    /Tốt.*Good.*3 ngày/,
    /Dễ.*Easy.*7 ngày/,
  ])
    expect(button(name)).toBeTruthy()
  await user.keyboard(' ')
  expect(screen.queryByText('Đáp án riêng 0')).toBeNull()
  for (let i = 0; i < 2; i++) {
    flip()
    click(/Again/)
    await screen.findByText('Câu 0')
    expect(screen.getByText('Hoàn thành 0/1 thẻ')).toBeTruthy()
    expect(screen.queryByText('Đáp án riêng 0')).toBeNull()
  }
  flip()
  click(/Good/)
  await screen.findByText('Bạn đã hoàn thành 1/1 thẻ.')
  await screen.findByText('Không còn thẻ đến hạn.')
  expect(state.calls.map((c) => c.repeatOfReviewId)).toEqual([undefined, id(101), id(102)])
  expect(new Set(state.calls.map((c) => c.requestKey)).size).toBe(3)
})
it('keeps a stable queue and resumes from the first page with the true remaining total', async () => {
  const state = setup(21)
  mount()
  await screen.findByText('Câu 0')
  expect(screen.getByText(/20 trong 21/)).toBeTruthy()
  for (let i = 0; i < 20; i++) {
    await screen.findByText('Câu ' + i)
    flip()
    click(/Hard/)
  }
  await screen.findByText('Còn 1 thẻ đến hạn.')
  click(/Ôn tiếp/)
  await screen.findByText('Câu 20')
  expect(state.reads).toEqual(['', '?limit=1', ''])
}, 15000)
it.each([
  [400, 'VALIDATION_ERROR', /Dữ liệu đánh giá không hợp lệ/],
  [404, 'NOT_FOUND', /Thẻ hoặc bộ thẻ không còn khả dụng/],
  [409, 'CONFLICT', /Có thay đổi đồng thời/],
  [429, 'RATE_LIMITED', /Có quá nhiều yêu cầu/],
  [401, 'UNAUTHENTICATED', /Phiên đã hết hạn/],
] as const)(
  'retains a lost repeat across %i, empty due and remount, without storing content',
  async (status, code, message) => {
    const state = setup()
    const view = mount()
    await screen.findByText('Câu 0')
    flip()
    click(/Again/)
    await screen.findByText('Câu 0')
    state.respond = () => {
      throw new TypeError()
    }
    flip()
    click(/Good/)
    await screen.findByText(/Chưa xác nhận được/)
    const repeat = state.calls[1]
    expect(repeat).toMatchObject({ rating: 'GOOD', repeatOfReviewId: id(101) })
    expect(repeat.requestKey).not.toBe(state.calls[0].requestKey)
    const finish = deferReview(state)
    click(/Gửi lại đánh giá/)
    await screen.findByText(/Đang xác nhận đánh giá/)
    await waitFor(() => expect(state.calls).toHaveLength(3))
    expect(state.calls[2]).toEqual(repeat)
    await finish(fail(status, code))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(message))
    expect(state.refresh).toHaveBeenCalledTimes(1)
    if (status === 401) {
      expect(button(/Xác thực lại/)).toBeTruthy()
      expect(screen.queryByText(/Gửi lại đánh giá|Đáp án riêng/)).toBeNull()
    } else {
      expect(button(/Gửi lại đánh giá/)).toBeTruthy()
      if (status === 404 || status === 409) expect(button(/Kiểm tra trạng thái thẻ/)).toBeTruthy()
    }
    expect(screen.queryByText(/private debug/)).toBeNull()
    const snapshot = JSON.stringify(sessionStorage)
    expect(snapshot).toContain(state.calls[1].requestKey)
    expect(snapshot).not.toMatch(/Câu 0|Đáp án|Bộ số|Số đếm|fixture/)
    expect(Object.values(sessionStorage).map((raw) => JSON.parse(raw))).toEqual([
      { flashcardId: id(0), ...repeat },
    ])
    view.unmount()
    state.respond = undefined
    await remount()
    await screen.findByText(/Đánh giá cần xác nhận/)
    expect(state.refresh).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(sessionStorage)).toBe(snapshot)
    expect(state.reads).toEqual([''])
    expect(state.calls).toHaveLength(3)
    click(/Gửi lại đánh giá/)
    await waitFor(() => expect(state.calls).toHaveLength(4))
    await screen.findByText(/Đã xác nhận đánh giá Tốt/)
    await screen.findByText('Chưa có thẻ đến hạn')
    expect(state.reads).toEqual(['', ''])
    expect(state.calls.slice(2)).toEqual([state.calls[1], state.calls[1]])
    expect(sessionStorage.length).toBe(0)
  },
)
it.each(['SUPERSEDED', 'UNAVAILABLE'])(
  'requires authoritative %s before releasing an uncertain review',
  async (status) => {
    const state = setup()
    mount()
    await screen.findByText('Câu 0')
    state.respond = () => {
      throw new TypeError()
    }
    flip()
    click(/Easy/)
    await screen.findByText(/Chưa xác nhận được/)
    state.respond = () => fail(404, 'NOT_FOUND')
    click(/Gửi lại đánh giá/)
    await screen.findByText('Kiểm tra trạng thái thẻ')
    click(/Kiểm tra trạng thái thẻ/)
    await screen.findByText(/Hãy gửi lại cùng đánh giá/)
    expect(sessionStorage.length).toBe(1)
    state.status = status
    state.cards = []
    click(/Kiểm tra trạng thái thẻ/)
    await screen.findByText('Tải lại danh sách')
    expect(sessionStorage.length).toBe(0)
    expect(screen.getByText('Hoàn thành 0/1 thẻ')).toBeTruthy()
    click(/Tải lại danh sách/)
    await screen.findByText('Chưa có thẻ đến hạn')
    expect(state.calls).toHaveLength(2)
  },
)
it('never requeues a superseded AGAIN or accepts a malformed receipt', async () => {
  const state = setup()
  state.respond = () => ok({ review: { id: id(55) } })
  mount()
  await screen.findByText('Câu 0')
  flip()
  click(/Again/)
  await screen.findByText(/Chưa xác nhận được/)
  expect(button(/Lật thẻ/).hasAttribute('disabled')).toBe(true)
  state.respond = undefined
  state.later = true
  click(/Gửi lại đánh giá/)
  await screen.findByText(/đã thay đổi sau đó/)
  await screen.findByText('Chưa có thẻ đến hạn')
  expect(state.calls[1]).toEqual(state.calls[0])
})
it.each([
  [409, 'STALE_CARD'],
  [409, 'INVALID_REPEAT'],
  [409, 'CARD_NOT_DUE'],
  [404, 'NOT_FOUND'],
] as const)(
  'reloads after a definitive %s %s without crediting a completion',
  async (status, code) => {
    const state = setup()
    mount()
    await screen.findByText('Câu 0')
    state.respond = () => fail(status, code)
    state.cards = []
    flip()
    click(/Easy/)
    await screen.findByRole('alert')
    expect(screen.getByText('Hoàn thành 0/1 thẻ')).toBeTruthy()
    click(/Tải lại danh sách/)
    await screen.findByText('Chưa có thẻ đến hạn')
    expect(state.calls).toHaveLength(1)
  },
)
it('blocks duplicate events and late results across owner changes', async () => {
  const state = setup()
  const finish = deferReview(state)
  const view = mount()
  await screen.findByText('Câu 0')
  flip()
  const target = button(/Good/)
  act(() => {
    target.click()
    target.click()
  })
  await screen.findByText(/Đang xác nhận/)
  await waitFor(() => expect(state.calls).toHaveLength(1))
  view.unmount()
  state.account.id = crypto.randomUUID()
  state.cards = []
  await remount()
  await screen.findByText('Chưa có thẻ đến hạn')
  await finish(fail(401, 'UNAUTHENTICATED'))
  expect(screen.queryByText(/Câu 0|Đáp án riêng|Đánh giá cần|hết hạn/)).toBeNull()
})
it('warns about blocked storage and recovers in memory on navigation', async () => {
  const state = setup()
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error()
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error()
  })
  const view = mount()
  await screen.findByText(/Trình duyệt chặn/)
  state.respond = () => {
    throw new TypeError()
  }
  flip()
  click(/Hard/)
  await screen.findByText(/Chưa xác nhận được/)
  view.unmount()
  state.respond = undefined
  await remount()
  await screen.findByText(/Đánh giá cần xác nhận/)
  click(/Gửi lại đánh giá/)
  await screen.findByText(/Đã xác nhận đánh giá Khó/)
  expect(state.calls[1]).toEqual(state.calls[0])
})
