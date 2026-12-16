// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'
import { authReturnState, getPostLoginPath } from '../auth/auth-policy'
import { attemptSchema, attempts } from './attempt-data'
import { quizReceipt, root } from './quiz-data'

const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
const stamp = '2026-12-17T00:00:00.000Z'
const quiz = crypto.randomUUID()
const attempt = crypto.randomUUID()
const route = '/app' + attempts + attempt
const topic = { id: crypto.randomUUID(), label: 'Đại số' }
const questions = ['2 + 3', '1 + 4'].map((prompt) => ({
  questionKey: crypto.randomUUID(),
  prompt,
  options: ['4', '5', '6', '7'],
  topic,
}))
const meta = {
  id: attempt,
  title: 'Tính nhẩm',
  difficulty: 'BEGINNER',
  quizId: quiz,
  createdAt: stamp,
}
const player = { ...meta, status: 'IN_PROGRESS', questionCount: 2, questions }
const result = {
  ...meta,
  status: 'SUBMITTED',
  totalQuestions: 2,
  score: 50,
  correctCount: 1,
  unansweredCount: 1,
  submittedAt: stamp,
  questions: questions.map((q, i) => ({
    ...q,
    selectedIndex: i === 0 ? 1 : null,
    isCorrect: i === 0,
    correctIndex: 1,
    explanation: 'Riêng tư',
  })),
}
const summary = {
  id: quiz,
  title: meta.title,
  difficulty: meta.difficulty,
  createdAt: stamp,
  updatedAt: stamp,
  questionCount: 2,
  document: null,
}
const ok = (data: unknown) => Response.json({ success: true, data })
const fail = (status: number) =>
  Response.json(
    {
      success: false,
      error: { code: status === 401 ? 'UNAUTHENTICATED' : 'CONFLICT', message: 'private debug' },
    },
    { status },
  )
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function hold() {
  let done!: () => void
  const promise = new Promise<void>((resolve) => {
    done = resolve
  })
  return { promise, release: () => act(async () => done()) }
}
beforeAll(() => {
  const dialog = HTMLDialogElement.prototype
  const original = { showModal: dialog.showModal, close: dialog.close }
  dialog.showModal = function () {
    this.open = true
  }
  dialog.close = function () {
    this.open = false
  }
  return () => {
    Object.assign(dialog, original)
  }
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
async function mount(path = route) {
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] })
  await act(async () => {
    render(
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>,
    )
  })
  return router
}
function setup() {
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal('crypto', webcrypto)
  const user = {
    id: crypto.randomUUID(),
    role: 'STUDENT',
    displayName: 'An',
    email: 'an@example.test',
    emailVerifiedAt: stamp,
    status: 'ACTIVE',
    avatarUrl: null,
    bio: null,
    preferences: {},
    createdAt: stamp,
    updatedAt: stamp,
  }
  const state = {
    user,
    starts: [] as string[],
    submits: [] as { answers: { questionKey: string; selectedIndex: number | null }[] }[],
    reads: [] as string[],
    details: 0,
    refresh: 0,
    current: attempt as string,
    onStart: undefined as undefined | (() => Response | Promise<Response>),
    onRead: undefined as undefined | (() => Response | Promise<Response>),
    onSubmit: undefined as undefined | (() => Response | Promise<Response>),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh') {
        state.refresh++
        return ok({ user, accessToken: 'fixture' })
      }
      if (path === '/users/me') return ok(user)
      if (path === '/quizzes')
        return ok({
          items: [summary],
          pagination: { page: 1, limit: 20, total: 1 },
          generationEnabled: false,
        })
      if (path === '/quizzes/' + quiz) {
        state.details++
        return ok({
          ...summary,
          questions: questions.map(({ questionKey, ...q }) => ({
            ...q,
            id: questionKey,
            correctIndex: 1,
            explanation: 'Riêng tư',
          })),
        })
      }
      if (path === '/quizzes/' + quiz + '/attempts') {
        const { requestKey } = JSON.parse(String(init.body))
        state.starts.push(requestKey)
        state.current = await quizReceipt(['quiz-attempt/v1', user.id, quiz, requestKey])
        return state.onStart ? state.onStart() : ok({ ...player, id: state.current })
      }
      if (path === attempts + state.current) {
        state.reads.push(path)
        return state.onRead ? state.onRead() : ok({ ...player, id: state.current })
      }
      if (path === attempts + state.current + '/submit') {
        state.submits.push(JSON.parse(String(init.body)))
        return state.onSubmit ? state.onSubmit() : ok({ ...result, id: state.current })
      }
      return fail(404)
    }),
  )
  return state
}
const lost = () => {
  throw new TypeError()
}
const play = async () => screen.findByRole('radio', { name: 'A 4' })
function send() {
  click('Nộp bài')
  click('Xác nhận nộp')
}
it.each([root, root + '/' + quiz])(
  'starts only on demand at %s and opens a dedicated player',
  async (path) => {
    const state = setup()
    state.user.role = 'INSTRUCTOR'
    await mount(path)
    await screen.findByText('Bắt đầu làm bài')
    expect(state.starts).toHaveLength(0)
    const deferred = hold()
    state.onStart = async () => {
      await deferred.promise
      return ok({ ...player, id: state.current })
    }
    const target = button('Bắt đầu làm bài')
    act(() => {
      target.click()
      target.click()
    })
    await waitFor(() => expect(state.starts).toHaveLength(1))
    expect(JSON.stringify(sessionStorage)).not.toMatch(/Tính nhẩm|Riêng tư|fixture|options/)
    expect(screen.queryByText(/Đang xác nhận lượt|Chưa xác nhận được lượt/)).toBeNull()
    await deferred.release()
    await play()
    expect(state.details).toBe(path === root ? 0 : 1)
    expect(state.reads).toEqual([attempts + state.current])
    expect(sessionStorage.length).toBe(0)
    expect(screen.queryByText('Riêng tư')).toBeNull()
  },
)
it.each([
  [409, /thay đổi đồng thời/],
  [429, /Quá nhiều/],
  [401, /Phiên đã hết hạn/],
] as const)(
  'keeps a start key across delayed digest, loss, GET failures, %i and reload',
  async (status, message) => {
    const state = setup()
    state.onStart = lost
    await mount(root)
    await screen.findByText('Bắt đầu làm bài')
    const gate = hold()
    const hash = webcrypto.subtle.digest.bind(webcrypto.subtle)
    const digest = vi.spyOn(webcrypto.subtle, 'digest').mockImplementationOnce(async (...args) => {
      await gate.promise
      return hash(...args)
    })
    click('Bắt đầu làm bài')
    await waitFor(() => expect(digest).toHaveBeenCalledTimes(1))
    expect(state.starts).toHaveLength(0)
    expect(button('Đang mở bài…').matches(':disabled')).toBe(true)
    await gate.release()
    await screen.findByText(/Chưa nhận được phản hồi/)
    const key = state.starts[0]
    expect(JSON.stringify(sessionStorage)).toContain(key)
    const expected = state.current
    for (const [code, text] of [
      [500, /Chưa nhận được/],
      [404, /Không tìm thấy lượt/],
    ] as const) {
      state.onRead = () => fail(code)
      click('Kiểm tra lượt làm bài')
      await waitFor(() => {
        expect(state.reads).toHaveLength(code === 500 ? 1 : 2)
        expect(button('Gửi lại yêu cầu').matches(':disabled')).toBe(false)
        expect(screen.getByRole('alert').textContent).toMatch(text)
      })
    }
    state.onStart = () => fail(status)
    click('Gửi lại yêu cầu')
    await waitFor(() => {
      expect(state.starts).toEqual([key, key])
      expect(screen.getByRole('alert').textContent).toMatch(message)
      expect(
        button(status === 401 ? 'Xác thực lại' : 'Kiểm tra lượt làm bài').matches(':disabled'),
      ).toBe(false)
    })
    expect(state.refresh).toBe(1)
    expect(JSON.stringify(sessionStorage)).toContain(key)
    cleanup()
    state.onRead = undefined
    await mount(root)
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra lượt làm bài' }))
    await play()
    expect(state.reads.every((v) => v === attempts + expected)).toBe(true)
    expect(state.starts).toEqual([key, key])
    expect(sessionStorage.length).toBe(0)
  },
)
it('changes, clears, navigates, cancels and accepts the other tab’s canonical score', async () => {
  const state = setup()
  await mount()
  const first = await play()
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  fireEvent.click(first)
  fireEvent.click(screen.getByRole('radio', { name: 'B 5' }))
  click('Câu sau')
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  click('Câu trước')
  expect(screen.getByRole('radio', { name: 'B 5', checked: true })).toBeTruthy()
  click('Xóa lựa chọn')
  expect(screen.getByText('Đã trả lời 0/2')).toBeTruthy()
  click('Nộp bài')
  expect(screen.getByText(/2 câu bỏ trống/)).toBeTruthy()
  click('Hủy')
  expect(state.submits).toHaveLength(0)
  const gate = hold()
  state.onSubmit = async () => {
    await gate.promise
    return ok(result)
  }
  click('Nộp bài')
  const target = button('Xác nhận nộp')
  act(() => {
    target.click()
    target.click()
  })
  await waitFor(() => expect(state.submits).toHaveLength(1))
  expect(state.submits[0].answers.map((a) => a.selectedIndex)).toEqual([null, null])
  expect(screen.queryByText('Đã nộp bài')).toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toMatch(/questionKey|selectedIndex|Tính nhẩm|fixture/)
  await gate.release()
  await screen.findByText('50%')
  expect(state.submits).toHaveLength(1)
  expect(screen.queryByRole('radio')).toBeNull()
  expect(sessionStorage.length).toBe(0)
})
it.each([409, 429, 401])(
  'freezes the submitted payload after loss, IN_PROGRESS and %i until authoritative GET',
  async (code) => {
    const state = setup()
    state.onSubmit = lost
    await mount()
    fireEvent.click(await play())
    send()
    await screen.findByText(/Chưa nhận được phản hồi/)
    expect(state.submits).toHaveLength(1)
    click('Kiểm tra kết quả')
    await screen.findByText(/Máy chủ chưa ghi nhận/)
    expect(screen.queryByRole('radio')).toBeNull()
    state.onSubmit = () => fail(code)
    click('Gửi lại bài nộp')
    await waitFor(() => {
      expect(state.submits).toEqual([state.submits[0], state.submits[0]])
      expect(screen.getByRole('alert').textContent).toMatch(
        code === 409 ? /thay đổi đồng thời/ : code === 429 ? /Quá nhiều/ : /Phiên đã hết hạn/,
      )
      expect(button(code === 401 ? 'Xác thực lại' : 'Kiểm tra kết quả')).toBeTruthy()
    })
    expect(state.refresh).toBe(1)
    cleanup()
    await mount()
    await screen.findByText(/Lựa chọn cũ không còn/)
    expect(state.submits).toHaveLength(2)
    state.onRead = () => ok({ ...result, quizId: null })
    click('Kiểm tra kết quả')
    await screen.findByText('50%')
    expect(state.starts).toHaveLength(0)
    expect(sessionStorage.length).toBe(0)
    cleanup()
    await mount()
    await screen.findByText('Đã nộp bài')
    expect(state.submits).toHaveLength(2)
    expect(screen.queryByText('Riêng tư')).toBeNull()
  },
)
it('rejects leaked fields, invalid receipts and mismatched ids; never fabricates success', async () => {
  const state = setup()
  for (const value of [
    { ...player, score: 0 },
    { ...player, questions: result.questions },
    { ...result, id: quiz },
    { ...result, score: 101 },
    { ...result, correctCount: 0 },
  ]) {
    expect(attemptSchema(attempt).safeParse(value).success).toBe(false)
  }
  state.onSubmit = () => ok({ ...result, id: quiz })
  await mount()
  await play()
  send()
  await screen.findByText(/Phản hồi không hợp lệ/)
  expect(screen.queryByText('Đã nộp bài')).toBeNull()
  expect(sessionStorage.length).toBe(1)
})
it('drops late start results after an owner switch and isolates in-memory recovery', async () => {
  const state = setup()
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error()
  })

  const gate = hold()
  state.onStart = async () => {
    await gate.promise
    return ok({ ...player, id: state.current })
  }
  await mount(root)
  await screen.findByText(/Trình duyệt chặn/)
  fireEvent.click(await screen.findByRole('button', { name: 'Bắt đầu làm bài' }))
  await waitFor(() => expect(state.starts).toHaveLength(1))
  const user = state.user.id
  cleanup()
  state.user.id = crypto.randomUUID()
  await mount(root)
  await screen.findByText('Bắt đầu làm bài')
  await gate.release()
  expect(screen.queryByText(/Kiểm tra lượt/)).toBeNull()
  expect(state.reads).toHaveLength(0)
  cleanup()
  state.user.id = user
  await mount(root)
  fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra lượt làm bài' }))
  await play()
  expect(state.starts).toHaveLength(1)
})
it('ignores stale submission after unmount, checks private routes and invalid ids', async () => {
  const state = setup()
  expect(getPostLoginPath('STUDENT', authReturnState({ returnTo: route }))).toBe(route)
  expect(getPostLoginPath('ADMIN', authReturnState({ returnTo: route }))).toBe('/admin')
  await mount('/app/quiz-attempts/invalid')
  await screen.findByText(/Đường dẫn lượt/)
  expect(state.reads).toHaveLength(0)
  cleanup()
  const gate = hold()
  state.onSubmit = async () => {
    await gate.promise
    return ok(result)
  }
  await mount()
  await play()
  send()
  await waitFor(() => expect(state.submits).toHaveLength(1))
  cleanup()
  state.user.role = 'INSTRUCTOR'
  state.onRead = () => fail(404)
  await mount()
  await screen.findByText(/Không tìm thấy lượt/)
  await gate.release()
  expect(screen.queryByText('50%')).toBeNull()
  expect(screen.queryByText(/private debug/)).toBeNull()
})
