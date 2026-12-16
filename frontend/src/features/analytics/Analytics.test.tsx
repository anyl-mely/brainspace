// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'
import { authReturnState, getPostLoginPath } from '../auth/auth-policy'
import { overviewSchema, type Overview } from './analytics-data'

const route = '/app/analytics'
const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const asOf = '2026-12-17T04:11:00.000Z'
const data = (days: 7 | 30): Overview => ({
  days,
  asOf,
  activityFrom: new Date(Date.parse(asOf) - days * 86400000).toISOString(),
  learningPaths: {
    totalPaths: 2,
    completedPaths: 1,
    totalItems: 10,
    completedItems: 2,
    progressPercent: 20,
  },
  courses: {
    totalEnrollments: 3,
    accessibleEnrollments: 2,
    unavailableEnrollments: 1,
    totalLessons: 10,
    completedLessons: 5,
    progressPercent: 50,
  },
  quizzes: {
    submittedAttempts: 2,
    totalQuestions: 6,
    answeredQuestions: 5,
    correctAnswers: 4,
    unansweredQuestions: 1,
    accuracyPercent: 80,
  },
  flashcards: { totalCards: 5, dueCards: 3 },
  studyTime: { status: 'UNAVAILABLE', activeSeconds: null },
  activity: {
    hasMore: false,
    items: [
      { type: 'QUIZ_SUBMITTED', id: id(1), title: 'Kết quả riêng', occurredAt: asOf },
      {
        type: 'LESSON_COMPLETED',
        id: id(2),
        title: 'Bài số một',
        courseId: id(6),
        lessonId: id(7),
        occurredAt: '2026-12-16T09:23:45.678Z',
      },
      {
        type: 'FLASHCARD_REVIEWED',
        id: id(3),
        title: 'Bộ thẻ',
        deckId: id(8),
        occurredAt: '2026-12-15T14:00:00.000Z',
      },
      {
        type: 'COURSE_ENROLLED',
        id: id(4),
        title: 'Khóa học',
        courseId: id(6),
        occurredAt: '2026-12-14T12:01:00.000Z',
      },
      {
        type: 'PATH_CREATED',
        id: id(5),
        title: 'Lộ trình ' + days,
        occurredAt: new Date(Date.parse(asOf) - days * 86400000).toISOString(),
      },
    ],
  },
})
const empty: Overview = {
  ...data(7),
  learningPaths: {
    totalPaths: 0,
    completedPaths: 0,
    totalItems: 0,
    completedItems: 0,
    progressPercent: 0,
  },
  courses: {
    totalEnrollments: 0,
    accessibleEnrollments: 0,
    unavailableEnrollments: 0,
    totalLessons: 0,
    completedLessons: 0,
    progressPercent: 0,
  },
  quizzes: {
    submittedAttempts: 0,
    totalQuestions: 0,
    answeredQuestions: 0,
    correctAnswers: 0,
    unansweredQuestions: 0,
    accuracyPercent: null,
  },
  flashcards: { totalCards: 0, dueCards: 0 },
  activity: { items: [], hasMore: false },
}
const ok = (value: unknown) => Response.json({ success: true, data: value })
const fail = (status: number) =>
  Response.json(
    {
      success: false,
      error: { code: status === 401 ? 'UNAUTHENTICATED' : 'ERROR', message: 'Private debug' },
    },
    { status },
  )
const button = (n: number) => screen.getByRole('button', { name: n + ' ngày' })
const main = () => within(screen.getByRole('main'))
const deferred = () => {
  let done!: () => void
  const promise = new Promise<void>((resolve) => {
    done = resolve
  })
  return { promise, release: () => act(async () => done()) }
}
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
function setup() {
  const state = {
    role: 'STUDENT',
    name: 'An',
    reads: [] as string[],
    signals: [] as AbortSignal[],
    refresh: 0,
    read: ((days: 7 | 30) => ok(data(days))) as (days: 7 | 30) => Response | Promise<Response>,
  }
  const user = () => ({
    id: state.name === 'An' ? id(11) : id(12),
    role: state.role,
    displayName: state.name,
    email: 'a@example.test',
    status: 'ACTIVE',
    emailVerifiedAt: asOf,
    createdAt: asOf,
    updatedAt: asOf,
    preferences: {},
    bio: null,
    avatarUrl: null,
  })
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const path = url.pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh') {
        state.refresh++
        return ok({ user: user(), accessToken: 'fixture-' + state.name })
      }
      if (new Headers(init.headers).get('Authorization') !== 'Bearer fixture-' + state.name)
        return fail(401)
      if (path === '/users/me') return ok(user())
      if (path === '/analytics/overview') {
        state.reads.push(url.search)
        state.signals.push(init.signal!)
        return state.read(url.search === '?days=30' ? 30 : 7)
      }
      if (path === '/enrollments/me/overview')
        return ok({
          asOf,
          stats: {
            enrolled: 0,
            unavailable: 0,
            inProgress: 0,
            completedCourses: 0,
            completedLessons: 0,
          },
          courses: [],
          nextLesson: null,
          activity: [],
        })
      if (path === '/flashcards/due')
        return ok({ asOf, items: [], pagination: { page: 1, limit: 1, total: 0 } })
      return fail(404)
    }),
  )
  return state
}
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
it('FE-01 opens analytics from LearnerHome and preserves approved return URLs', async () => {
  const state = setup()
  state.role = 'INSTRUCTOR'
  for (const role of ['STUDENT', 'INSTRUCTOR'] as const)
    expect(getPostLoginPath(role, authReturnState({ returnTo: route + '?days=30' }))).toBe(
      route + '?days=30',
    )
  expect(getPostLoginPath('ADMIN', authReturnState({ returnTo: route }))).toBe('/admin')
  expect(authReturnState({ returnTo: '/app?days=7' })).toBeUndefined()
  const router = await mount('/app')
  await screen.findByText('Tổng quan học tập')
  await act(() => router.navigate(route))
  await screen.findByText('80%')
  await act(() => router.navigate(-1))
  await screen.findByText('Tổng quan học tập')
  expect(state.reads).toEqual(['?days=7'])
})
it('FE-02/04 renders weighted totals, unavailable study time and resource links from typed ids only', async () => {
  setup()
  await mount()
  await screen.findByText('Đúng 4 / 5 câu đã trả lời')
  expect(main().getByText('80%')).toBeTruthy()
  expect(main().getByText(/1 câu bỏ trống/)).toBeTruthy()
  expect(main().getByText('Chưa có dữ liệu thời gian học')).toBeTruthy()
  expect(main().queryByText(/0 phút/)).toBeNull()
  expect(main().getByRole('progressbar', { name: 'Tiến độ lộ trình' }).getAttribute('value')).toBe(
    '20',
  )
  expect(main().getByRole('progressbar', { name: 'Tiến độ khóa học' }).getAttribute('value')).toBe(
    '50',
  )
  expect(main().getByRole('link', { name: 'Ôn tập thẻ' }).getAttribute('href')).toBe(
    '/app/flashcards/review',
  )
  const items = main().getAllByRole('listitem')
  expect(items.map((el) => el.querySelector('a')?.getAttribute('href'))).toEqual([
    '/app/quiz-attempts/' + id(1) + '/result',
    '/app/enrollments/' + id(6) + '/lessons/' + id(7),
    '/app/flashcards/' + id(8),
    '/app/enrollments/' + id(6),
    '/app/paths/' + id(5),
  ])
  expect(items[0].querySelector('time')?.dateTime).toBe(asOf)
  expect(items[0].querySelector('time')?.textContent).toBe(
    new Date(asOf).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }),
  )
  expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(
    /Kết quả riêng|analytics|correctAnswers/,
  )
})
it('FE-02 separates null accuracy, zero activity and a new learner', async () => {
  const state = setup()
  state.read = () => ok(empty)
  await mount()
  await screen.findByText('Chưa có hoạt động trong khoảng thời gian này')
  expect(main().getAllByText('0%')).toHaveLength(2)
  expect(main().getByText('Chưa có dữ liệu')).toBeTruthy()
  expect(main().getByText('Chưa có thẻ ghi nhớ')).toBeTruthy()
  expect(main().getByText('Chưa có lộ trình')).toBeTruthy()
})
it('FE-02 renders a measured zero even with an empty activity window', async () => {
  const state = setup()
  state.read = () =>
    ok({
      ...data(7),
      quizzes: { ...data(7).quizzes, correctAnswers: 0, accuracyPercent: 0 },
      flashcards: { totalCards: 1, dueCards: 0 },
      activity: empty.activity,
    })
  await mount()
  await screen.findByText('Không còn thẻ đến hạn')
  expect(main().getByText('0%')).toBeTruthy()
  expect(main().getByText('Đúng 0 / 5 câu đã trả lời')).toBeTruthy()
  expect(main().getByText('20%')).toBeTruthy()
})
it('FE-03 cancels delayed seven-day results when thirty days finishes first', async () => {
  const state = setup(),
    gate = deferred()
  state.read = async (days) => {
    if (days === 7) await gate.promise
    return ok(data(days))
  }
  const router = await mount()
  await screen.findByText('Đang tải dữ liệu học tập…')
  await waitFor(() => expect(state.reads).toEqual(['?days=7']))
  expect(screen.queryByText('0%')).toBeNull()
  fireEvent.click(button(30))
  await screen.findByText('Lộ trình 30')
  expect(state.signals[0].aborted).toBe(true)
  await gate.release()
  expect(router.state.location.search).toBe('?days=30')
  expect(button(30).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Lộ trình 7')).toBeNull()
  expect(state.reads).toEqual(['?days=7', '?days=30'])
})
it('FE-03/06 supports Enter, Space, history, deep link and safe query fallback', async () => {
  const state = setup(),
    user = userEvent.setup()
  const router = await mount(route + '?days=30')
  await screen.findByText('Lộ trình 30')
  button(7).focus()
  await user.keyboard('{Enter}')
  await screen.findByText('Lộ trình 7')
  await act(() => router.navigate(-1))
  await screen.findByText('Lộ trình 30')
  await act(() => router.navigate(1))
  await screen.findByText('Lộ trình 7')
  button(30).focus()
  await user.keyboard(' ')
  await screen.findByText('Lộ trình 30')
  await act(() => router.navigate(route + '?days=7&days=30'))
  await screen.findByText('Lộ trình 7')
  expect(state.reads).toEqual(['?days=30', '?days=7', '?days=30', '?days=7', '?days=30', '?days=7'])
})
it('FE-04 announces truncation and rejects forged or out-of-window metadata', async () => {
  const state = setup(),
    o = data(7)
  const items = Array.from({ length: 20 }, (_, i) => ({
    ...o.activity.items[0],
    id: id(20 - i),
    title: '字'.repeat(145),
  }))
  state.read = () => ok({ ...o, activity: { hasMore: true, items } })
  await mount()
  await screen.findByText('Chỉ hiển thị 20 hoạt động gần nhất.')
  expect(main().getAllByRole('listitem')).toHaveLength(20)
  for (const diff of [
    { url: 'https://example.test' },
    { occurredAt: '2026-12-17T04:11:00.001Z' },
    { title: null },
    { id: 'bad' },
    { snapshotJson: {} },
  ]) {
    expect(
      overviewSchema.safeParse({
        ...o,
        activity: { items: [{ ...items[0], ...diff }], hasMore: false },
      }).success,
    ).toBe(false)
  }
  for (const diff of [
    { days: 30 },
    { asOf: 'bad' },
    { activity: { items: items.reverse(), hasMore: true } },
    { courses: { ...o.courses, progressPercent: 30 } },
    { quizzes: { ...o.quizzes, accuracyPercent: 75 } },
    { flashcards: { dueCards: 3, totalCards: 2 } },
    { studyTime: { activeSeconds: 0, status: 'UNAVAILABLE' } },
  ])
    expect(overviewSchema.safeParse({ ...o, ...diff }).success).toBe(false)
})
it.each([401, 403])(
  'FE-05 suppresses stale results and never automatically retries %i',
  async (status) => {
    const state = setup()
    await mount()
    await screen.findByText('Kết quả riêng')
    state.read = () => fail(status)
    fireEvent.click(button(30))
    await screen.findByRole('alert')
    expect(state.reads).toHaveLength(2)
    expect(state.refresh).toBe(1)
    expect(screen.queryByText('Kết quả riêng')).toBeNull()
    expect(screen.queryByText('80%')).toBeNull()
    expect(screen.queryByText(/Private debug/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
  },
)
it.each(['network', 'dto', 'window', '409', '429'])(
  'FE-05 fails closed on %s and recovers only by explicit retry',
  async (mode) => {
    const state = setup()
    state.read = () => {
      if (mode === 'network') throw new TypeError('private')
      if (mode === 'dto') return ok({ ...data(7), extra: 'forbidden' })
      if (mode === 'window') return ok(data(30))
      return fail(Number(mode))
    }
    await mount()
    await screen.findByRole('alert')
    expect(state.reads).toHaveLength(1)
    expect(screen.queryByText('80%')).toBeNull()
    const gate = deferred()
    state.read = async () => {
      await gate.promise
      return ok(data(7))
    }
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(state.reads).toHaveLength(2))
    await screen.findByText('Đang cập nhật dữ liệu học tập…')
    await gate.release()
    await screen.findByText('Kết quả riêng')
    expect(state.reads).toHaveLength(2)
  },
)
it('FE-05 refetches when a refresh changes learner and role', async () => {
  const state = setup()
  const router = await mount()
  await screen.findByText('Kết quả riêng')
  state.name = 'Bình'
  state.role = 'INSTRUCTOR'
  state.read = () => ok(empty)
  await act(() => router.navigate('/app'))
  await screen.findByText('Xin chào, Bình!')
  await act(() => router.navigate(route))
  await screen.findByText('Chưa có lộ trình')
  expect(screen.queryByText('Kết quả riêng')).toBeNull()
  expect(state.reads).toHaveLength(2)
})
