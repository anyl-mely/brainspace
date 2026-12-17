// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'
import { authReturnState, getPostLoginPath } from '../auth/auth-policy'
import { recommendationsSchema } from './recommendation-data'
import { topicStatsSchema } from './topic-data'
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
    recs: (() => ok(noActions)) as (signal: AbortSignal) => Response | Promise<Response>,
    recommendationReads: [] as string[],
    topics: ((params: URLSearchParams) =>
      ok({
        asOf,
        days: null,
        from: null,
        items: [],
        pagination: { page: 1, limit: Number(params.get('limit')), total: 0 },
      })) as (params: URLSearchParams, signal: AbortSignal) => Response | Promise<Response>,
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
      if (path === '/analytics/recommendations') {
        state.recommendationReads.push((init.method ?? 'GET') + url.search)
        return state.recs(init.signal!)
      }
      if (path === '/analytics/topics') return state.topics(url.searchParams, init.signal!)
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

const panel = () => within(screen.getByRole('region', { name: 'Kết quả theo chủ đề' }))
const filter = (n: 7 | 30 | null) =>
  panel().getByRole('button', { name: (n ? n + ' ngày' : 'Toàn bộ') + ' theo chủ đề' })
const row = (n: number, c: number, a: number, classification: string, label = 'Chủ đề ' + n) => ({
  topicId: id(n),
  label,
  correctCount: c,
  answeredCount: a,
  accuracy: a ? (c / a) * 100 : null,
  classification,
})
function topicData(items: unknown[], days: 7 | 30 | null = null, page = 1, total = items.length) {
  return {
    items,
    asOf,
    days,
    from: days ? new Date(Date.parse(asOf) - days * 86400000).toISOString() : null,
    pagination: { page, limit: 8, total },
  }
}
const insufficient = 'INSUFFICIENT_DATA'
const sample = [
  row(1, 0, 0, insufficient),
  row(2, 0, 2, insufficient),
  row(3, 2, 2, insufficient),
  row(4, 0, 5, 'REINFORCE'),
  row(5, 2, 5, 'REINFORCE'),
  row(6, 3, 5, 'PRACTICE_MORE'),
  row(7, 4, 5, 'GOOD'),
  row(8, 5, 5, 'GOOD'),
]
it('ANA-02 FE-01/02 distinguishes null, zero, small and classified samples beside overview', async () => {
  const state = setup()
  state.topics = () => ok(topicData(sample))
  await mount()
  await screen.findByText('Kết quả riêng')
  await panel().findByRole('table')
  const values = [
    ['Chưa có dữ liệu', 'Chưa đủ dữ liệu'],
    ['0%', 'Chưa đủ dữ liệu'],
    ['100%', 'Chưa đủ dữ liệu'],
    ['0%', 'Cần củng cố'],
    ['40%', 'Cần củng cố'],
    ['60%', 'Luyện thêm'],
    ['80%', 'Kết quả tốt'],
    ['100%', 'Kết quả tốt'],
  ]
  const lines = panel().getAllByRole('row').slice(1)
  expect(lines).toHaveLength(8)
  lines.forEach((el, i) => {
    const r = sample[i],
      cells = within(el)
    expect(cells.getByRole('rowheader').textContent).toBe(r.label)
    expect(cells.getByText(r.correctCount + ' / ' + r.answeredCount)).toBeTruthy()
    for (const v of values[i]) expect(cells.getByText(v)).toBeTruthy()
  })
  expect(panel().queryByRole('link')).toBeNull()
  expect(panel().getByText('8 chủ đề · Trang 1 / 1')).toBeTruthy()
  expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(
    /Chủ đề 1|topic-analytics|classification/,
  )
})
it('ANA-02 FE-02 keeps the topic panel on overview failure and avoids misleading rounded thresholds', async () => {
  const state = setup()
  state.read = () => fail(503)
  state.topics = () =>
    ok(
      topicData([
        row(1, 59999, 100000, 'REINFORCE', 'ĐồThị'.repeat(25)),
        row(2, 79999, 100000, 'PRACTICE_MORE'),
      ]),
    )
  await mount()
  await screen.findByRole('alert')
  await panel().findByText('< 60%')
  expect(panel().getByText('< 80%')).toBeTruthy()
  expect(panel().getByText('ĐồThị'.repeat(25))).toBeTruthy()
  state.read = () => ok(data(7))
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
  await screen.findByText('Kết quả riêng')
  expect(panel().getByText('< 80%')).toBeTruthy()
})
it('ANA-02 FE-03 keeps activity independent, resets page and aborts a late response on keyboard navigation', async () => {
  const state = setup(),
    gate = deferred(),
    user = userEvent.setup()
  const calls: string[] = [],
    signals: AbortSignal[] = []
  state.topics = async (params, signal) => {
    calls.push(params.toString())
    signals.push(signal)
    if (params.get('days') === '7') {
      await gate.promise
      return ok(topicData([row(10, 1, 1, insufficient, 'Tuần')], 7))
    }
    if (params.get('days') === '30')
      return ok(topicData([row(11, 3, 5, 'PRACTICE_MORE', 'Tháng')], 30))
    if (params.get('page') === '2') return ok(topicData([row(9, 2, 2, insufficient)], null, 2, 9))
    return ok(topicData(sample, null, 1, 9))
  }
  const router = await mount()
  await screen.findByText('Chủ đề 1')
  fireEvent.click(panel().getByRole('button', { name: 'Trang sau' }))
  await panel().findByText('Chủ đề 9')
  filter(7).focus()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(calls).toHaveLength(3))
  expect(panel().queryByText('Chủ đề 9')).toBeNull()
  expect(panel().getByRole('status')).toBeTruthy()
  filter(30).focus()
  await user.keyboard(' ')
  await panel().findByText('Tháng')
  expect(signals[2].aborted).toBe(true)
  await gate.release()
  expect(panel().queryByText('Tuần')).toBeNull()
  expect(filter(30).getAttribute('aria-pressed')).toBe('true')
  expect(router.state.location.search).toBe('')
  expect(state.reads).toEqual(['?days=7'])
  fireEvent.click(button(30))
  await screen.findByText('Lộ trình 30')
  expect(panel().getByText('Tháng')).toBeTruthy()
  expect(calls).toEqual([
    'page=1&limit=8',
    'page=2&limit=8',
    'page=1&limit=8&days=7',
    'page=1&limit=8&days=30',
  ])
  fireEvent.click(filter(null))
  await panel().findByText('Chủ đề 1')
  expect(router.state.location.search).toBe('?days=30')
})
it('ANA-02 FE-03 returns to a valid page once when the total shrinks', async () => {
  const state = setup(),
    pages: string[] = []
  state.topics = (p) => {
    pages.push(p.get('page')!)
    if (pages.length === 1) return ok(topicData(sample, null, 1, 9))
    return ok(topicData([], null, Number(p.get('page'))))
  }
  await mount()
  await screen.findByText('Chủ đề 1')
  fireEvent.click(panel().getByRole('button', { name: 'Trang sau' }))
  await panel().findByText('Chưa có chủ đề')
  expect(pages).toEqual(['1', '2', '1'])
})
it.each(['network', 'dto', 'page', 'limit', 'days', '409', '429'])(
  'ANA-02 FE-04 isolates %s errors and waits for explicit topic retry',
  async (mode) => {
    const state = setup(),
      gate = deferred()
    let calls = 0
    state.topics = async () => {
      calls++
      if (calls > 1) {
        await gate.promise
        return ok(topicData(sample))
      }
      if (mode === 'network') throw Error('Private')
      if (mode === 'dto') return ok(topicData([{ ...sample[0], snapshotJson: {} }]))
      if (mode === 'page') return ok(topicData([], null, 2))
      if (mode === 'limit')
        return ok({ ...topicData([]), pagination: { page: 1, limit: 20, total: 0 } })
      if (mode === 'days') return ok(topicData([], 30))
      return fail(Number(mode))
    }
    await mount()
    await screen.findByText('Kết quả riêng')
    await panel().findByRole('alert')
    expect(panel().queryByText('Chưa có chủ đề')).toBeNull()
    expect(calls).toBe(1)
    fireEvent.click(panel().getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(calls).toBe(2))
    await panel().findByText('Đang cập nhật kết quả theo chủ đề…')
    await gate.release()
    await panel().findByText('Chủ đề 1')
    expect(state.reads).toHaveLength(1)
  },
)
it.each([401, 403])(
  'ANA-02 FE-05 removes old rows on %i without login or request replay',
  async (status) => {
    const state = setup()
    let calls = 0
    state.topics = () => (++calls === 1 ? ok(topicData(sample)) : fail(status))
    await mount()
    await screen.findByText('Chủ đề 1')
    fireEvent.click(filter(7))
    await panel().findByRole('alert')
    expect(panel().queryByText('Chủ đề 1')).toBeNull()
    expect(panel().queryByRole('button', { name: 'Thử lại' })).toBeNull()
    expect(!!panel().queryByRole('button', { name: 'Xác thực lại' })).toBe(status === 401)
    expect(calls).toBe(2)
    expect(state.refresh).toBe(1)
  },
)
it('ANA-02 FE-05 aborts on unmount and does not reuse another owner’s rows or range', async () => {
  const state = setup(),
    gate = deferred()
  const signals: AbortSignal[] = []
  state.topics = async (p, signal) => {
    signals.push(signal)
    if (p.has('days')) {
      await gate.promise
      return ok(topicData(sample, 7))
    }
    return ok(topicData(state.name === 'An' ? sample : []))
  }
  const router = await mount()
  await screen.findByText('Chủ đề 1')
  fireEvent.click(filter(7))
  await waitFor(() => expect(signals).toHaveLength(2))
  state.name = 'Bình'
  state.role = 'INSTRUCTOR'
  await act(() => router.navigate('/app'))
  await screen.findByText('Xin chào, Bình!')
  expect(signals[1].aborted).toBe(true)
  await act(() => router.navigate(route))
  await screen.findByText('Chưa có chủ đề')
  await gate.release()
  expect(filter(null).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByText('Chủ đề 1')).toBeNull()
})
it('ANA-02 FE-04 rejects invalid counts, duplicate topics, swapped totals, ranges and forged classes', () => {
  const d = topicData(sample)
  for (const patch of [
    { classification: 'GOOD' },
    { accuracy: 0 },
    { answeredCount: -1 },
    { correctCount: 1 },
    { topicId: sample[1].topicId },
    { label: ' ' },
    { url: 'bad' },
  ])
    expect(
      topicStatsSchema.safeParse({ ...d, items: [{ ...sample[0], ...patch }, ...sample.slice(1)] })
        .success,
    ).toBe(false)
  for (const patch of [
    { days: 7 },
    { from: asOf },
    { items: [] },
    { pagination: { page: 2, limit: 8, total: 8 } },
  ])
    expect(topicStatsSchema.safeParse({ ...d, ...patch }).success).toBe(false)
})

const noActions = { asOf, dueCards: 0, weakTopicCount: 0, hasMoreWeakTopics: false, weakTopics: [] }
const resultLink = { type: 'QUIZ_RESULT', attemptId: id(75), title: 'Mạng máy tính' }
const quizLink = { type: 'QUIZ', quizId: id(76), title: 'Thử sức' }
const recData = {
  ...noActions,
  dueCards: 23,
  weakTopicCount: 2,
  weakTopics: [
    { ...row(51, 0, 5, 'REINFORCE', 'HTTP'), targets: [resultLink] },
    {
      ...row(52, 2, 5, 'REINFORCE', 'React State'),
      targets: [
        quizLink,
        { type: 'FLASHCARD_DECK', deckId: id(77), title: 'Ghi nhớ' },
        { type: 'DOCUMENT', documentId: id(78), title: 'Tài liệu nhập môn' },
      ],
    },
  ],
}
const actions = () => within(screen.getByRole('region', { name: 'Đề xuất ôn tập' }))
const emptyActions = 'Chưa có hoạt động cần ưu tiên ôn tập'

it('ANA-03 FE-01 puts all due cards first, then real resource names and typed routes in server order', async () => {
  const state = setup()
  state.recs = () => ok(recData)
  await mount()
  await screen.findByText('23 thẻ đến hạn')
  expect(
    actions()
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent),
  ).toEqual(['23 thẻ đến hạn', 'HTTP', 'React State'])
  expect(actions().getByRole('article', { name: 'React State' }).textContent).toContain(
    '40% · Đúng 2/5 câu đã trả lời',
  )
  expect(actions().getByText(/tất cả câu sai và câu bỏ trống/)).toBeTruthy()
  expect(
    actions()
      .getAllByRole('link')
      .map((l) => l.getAttribute('href')),
  ).toEqual([
    '/app/flashcards/review',
    '/app/quiz-attempts/' + id(75) + '/result',
    '/app/quizzes/' + id(76),
    '/app/flashcards/' + id(77),
    '/app/library/' + id(78),
  ])
  expect(actions().getByRole('link', { name: 'Mở tài liệu Tài liệu nhập môn' })).toBeTruthy()
  expect(state.recommendationReads).toEqual(['GET'])
  expect([JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join('')).not.toContain(
    id(75),
  )
})
it.each([0, 1])(
  'ANA-03 FE-01 shows only the actions from recommendations when due=%i',
  async (dueCards) => {
    const state = setup()
    state.recs = () => ok({ ...noActions, dueCards })
    await mount()
    await screen.findByText(dueCards ? '1 thẻ đến hạn' : emptyActions)
    expect(actions().queryAllByRole('link')).toHaveLength(dueCards)
    expect(actions().queryByRole('article')).toBeNull()
  },
)
it('ANA-03 FE-02 shows top five, accurate threshold and no fabricated actions', async () => {
  const state = setup()
  state.recs = () =>
    ok({
      ...noActions,
      weakTopicCount: 11,
      hasMoreWeakTopics: true,
      weakTopics: [0, 1, 2, 3, 4].map((i) => ({
        ...row(60 + i, 59999, 100000, 'REINFORCE'),
        targets: [],
      })),
    })
  await mount()
  await screen.findByText(/trong tổng số 11 chủ đề/)
  expect(actions().getAllByRole('article')).toHaveLength(5)
  expect(actions().getAllByText('< 60%')).toHaveLength(5)
  expect(actions().getAllByText(/Chưa có tài nguyên ôn tập/)).toHaveLength(5)
  expect(actions().queryByRole('link')).toBeNull()
})
it('ANA-03 FE-02 rejects injected fields, duplicate or unordered targets and weak groups, rounded and insufficient evidence', () => {
  const [a, b] = recData.weakTopics
  for (const patch of [
    { dueCards: -1 },
    { weakTopicCount: 3 },
    { hasMoreWeakTopics: true },
    { weakTopics: [a, a] },
    { weakTopics: [b, a] },
    ...[
      row(51, 0, 4, 'REINFORCE'),
      row(51, 3, 5, 'REINFORCE'),
      row(51, 4, 5, 'GOOD'),
      { accuracy: 1 },
      { snapshotJson: {} },
      ...[
        [resultLink, quizLink],
        [resultLink, resultLink],
        [{ ...resultLink, url: 'bad' }],
        [{ ...quizLink, quizId: '../other' }],
        [...b.targets].reverse(),
      ].map((targets) => ({ targets })),
    ].map((p) => ({ weakTopics: [{ ...a, ...p }, b] })),
  ])
    expect(recommendationsSchema.safeParse({ ...recData, ...patch }).success).toBe(false)
})
it('ANA-03 FE-04 keeps the same all-time request across both filters, then refetches on return', async () => {
  const state = setup()
  state.recs = () => ok(recData)
  state.topics = (p) => ok(topicData(sample, p.has('days') ? 7 : null))
  const router = await mount()
  await screen.findByText('23 thẻ đến hạn')
  await screen.findByText('Chủ đề 1')
  fireEvent.click(filter(7))
  await waitFor(() => expect(filter(7).getAttribute('aria-pressed')).toBe('true'))
  fireEvent.click(button(30))
  await screen.findByText('Lộ trình 30')
  expect(actions().getByText('23 thẻ đến hạn')).toBeTruthy()
  expect(state.recommendationReads).toEqual(['GET'])
  await act(() => router.navigate('/app'))
  await screen.findByText('Xin chào, An!')
  state.recs = () => ok(noActions)
  await act(() => router.navigate(route))
  await screen.findByText(emptyActions)
  expect(actions().queryByRole('link')).toBeNull()
  expect(state.recommendationReads).toEqual(['GET', 'GET'])
})
it.each(['409', '429', 'network', 'dto'])(
  'ANA-03 FE-05 isolates %s and awaits the actual retry response',
  async (mode) => {
    const state = setup(),
      gate = deferred()
    state.recs = async () => {
      if (state.recommendationReads.length > 1) {
        await gate.promise
        return ok(recData)
      }
      if (mode === 'network') throw Error('Private')
      if (mode === 'dto') return ok({ ...recData, objectKey: 'private' })
      return fail(Number(mode))
    }
    await mount()
    await screen.findByText('Kết quả riêng')
    await actions().findByRole('alert')
    await panel().findByText('Chưa có chủ đề')
    expect(actions().queryByText(emptyActions)).toBeNull()
    expect(state.recommendationReads).toEqual(['GET'])
    fireEvent.click(actions().getByRole('button', { name: 'Thử lại' }))
    await waitFor(() => expect(state.recommendationReads).toEqual(['GET', 'GET']))
    await actions().findByText('Đang cập nhật đề xuất ôn tập…')
    expect(actions().queryByRole('link')).toBeNull()
    await gate.release()
    await actions().findByText('23 thẻ đến hạn')
    expect(state.reads).toHaveLength(1)
  },
)
it.each([401, 403])('ANA-03 FE-05 denies %i without refreshing or replaying', async (status) => {
  const state = setup()
  state.recs = () => fail(status)
  await mount()
  await screen.findByText('Kết quả riêng')
  await actions().findByRole('alert')
  expect(actions().queryByRole('button', { name: 'Thử lại' })).toBeNull()
  expect(!!actions().queryByRole('button', { name: 'Xác thực lại' })).toBe(status === 401)
  expect(state.recommendationReads).toEqual(['GET'])
  expect(state.refresh).toBe(1)
})
it('ANA-03 FE-05 aborts the pending request and ignores it after an owner and role change', async () => {
  const state = setup(),
    gate = deferred()
  const signals: AbortSignal[] = []
  state.recs = async (signal) => {
    signals.push(signal)
    if (signals.length === 1) {
      await gate.promise
      return ok(recData)
    }
    return ok(noActions)
  }
  const router = await mount()
  await screen.findByText('Đang tải đề xuất ôn tập…')
  await waitFor(() => expect(signals).toHaveLength(1))
  expect(actions().queryByText(emptyActions)).toBeNull()
  state.role = 'INSTRUCTOR'
  state.name = 'Bình'
  await act(() => router.navigate('/app'))
  await screen.findByText('Xin chào, Bình!')
  expect(signals[0].aborted).toBe(true)
  await act(() => router.navigate(route))
  await screen.findByText(emptyActions)
  await gate.release()
  expect(signals).toHaveLength(2)
  expect(actions().queryByRole('link')).toBeNull()
})
