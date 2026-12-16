// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'
import { overviewPath, type LearningOverview } from './learning-overview'

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const asOf = '2026-12-15T04:00:00.000Z'
const empty: LearningOverview = {
  asOf,
  stats: { enrolled: 0, unavailable: 0, inProgress: 0, completedCourses: 0, completedLessons: 0 },
  courses: [],
  nextLesson: null,
  activity: [],
}
const started: LearningOverview = {
  asOf,
  stats: { enrolled: 3, unavailable: 0, inProgress: 1, completedCourses: 1, completedLessons: 3 },
  courses: [
    { id: id(1), title: 'Kiểu dữ liệu', progress: { completed: 1, total: 3, percent: 33 } },
    { id: id(2), title: 'Cơ sở dữ liệu', progress: { completed: 0, total: 5, percent: 0 } },
    { id: id(3), title: 'Mạng máy tính', progress: { completed: 2, total: 2, percent: 100 } },
  ],
  nextLesson: {
    id: id(4),
    title: 'Kiểu số',
    courseId: id(1),
    courseTitle: 'Kiểu dữ liệu',
    chapterTitle: 'Chương đầu',
  },
  activity: [
    {
      courseId: id(1),
      courseTitle: 'Kiểu dữ liệu',
      lessonId: id(5),
      lessonTitle: 'Kiểu chuỗi',
      at: '2026-12-08T04:00:00.000Z',
    },
    {
      courseId: id(3),
      courseTitle: 'Mạng máy tính',
      lessonId: id(6),
      lessonTitle: 'Giao thức',
      at: '2026-11-15T04:00:00.000Z',
    },
    {
      courseId: id(2),
      courseTitle: 'Cơ sở dữ liệu',
      lessonId: null,
      lessonTitle: null,
      at: '2026-11-15T03:59:59.999Z',
    },
  ],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function openDashboard(data: LearningOverview, role = 'STUDENT') {
  const state = { data, reads: 0, identity: 'An', status: 200, pause: Promise.resolve(), due: 0 }
  const user = () => ({
    role,
    id: state.identity,
    displayName: state.identity,
    email: 'learner@example.test',
    status: 'ACTIVE',
    emailVerifiedAt: asOf,
    createdAt: asOf,
    updatedAt: asOf,
    preferences: {},
    bio: null,
    avatarUrl: null,
  })
  const ok = (data: unknown) => Response.json({ success: true, data })
  const fail = (status: number) =>
    Response.json(
      {
        success: false,
        error: {
          code: status === 401 ? 'UNAUTHENTICATED' : 'INVALID_REQUEST',
          message: 'private error',
        },
      },
      { status },
    )
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh')
        return ok({ user: user(), accessToken: 'fixture-' + state.identity })
      if (path === '/users/me') return ok(user())
      if (path === '/flashcards/due') {
        if (state.due < 0) return fail(503)
        const sample = {
          id: id(8),
          front: 'Q',
          back: 'A',
          updatedAt: asOf,
          dueAt: asOf,
          deck: { id: id(9), title: 'Thẻ' },
          topic: { id: id(10), label: 'Chủ đề' },
        }
        return ok({
          asOf,
          items: state.due ? [sample] : [],
          pagination: { page: 1, limit: 1, total: state.due },
        })
      }
      if (path === overviewPath) {
        state.reads++
        if (new Headers(init.headers).get('Authorization') !== 'Bearer fixture-' + state.identity)
          return fail(401)
        await state.pause
        return state.status === 200 ? ok(state.data) : fail(state.status)
      }
      return fail(404)
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/app'] })
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { state, router, user: userEvent.setup() }
}

it('uses the full due count without enrollments and links directly to review', async () => {
  const { state } = openDashboard(empty)
  state.due = 38
  await screen.findByText('38 thẻ')
  expect(screen.getByRole('link', { name: 'Ôn tập' }).getAttribute('href')).toBe(
    '/app/flashcards/review',
  )
  expect(screen.queryByText('A')).toBeNull()
})
it('keeps course actions available when due fails and retries only the count', async () => {
  const { state, user } = openDashboard(started)
  state.due = -1
  const retry = await screen.findByRole('button', { name: 'Tải lại số thẻ' })
  await screen.findByText('Kiểu số')
  expect(screen.queryByText('0 thẻ')).toBeNull()
  state.due = 0
  await user.click(retry)
  await screen.findByText('0 thẻ')
  expect(state.reads).toBe(1)
})
it('waits for private data, preserves zero counts and directs a new instructor to the learner catalog', async () => {
  const { state } = openDashboard(empty, 'INSTRUCTOR')
  let resolve!: () => void
  state.pause = new Promise((done) => {
    resolve = done
  })
  await screen.findByText('Đang tải tổng quan học tập…')
  expect(screen.queryByRole('definition')).toBeNull()
  resolve()
  await screen.findByText('Bạn chưa ghi danh khóa học nào.')
  expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual([
    '0',
    '0',
    '0',
    '0',
  ])
  const main = within(screen.getByRole('main'))
  expect(main.getByRole('link', { name: 'Khám phá khóa học' }).getAttribute('href')).toBe(
    '/courses?workspace=learning',
  )
  expect(main.queryByRole('progressbar')).toBeNull()
  expect(main.queryByText('Hoạt động gần đây')).toBeNull()
})

it('personalizes real counts, labels each progress bar and opens the suggested deep link with Enter', async () => {
  const { router, user } = openDashboard(started)
  await screen.findByText('Xin chào, An!')
  const next = await screen.findByRole('link', { name: 'Tiếp tục học' })
  expect(screen.getAllByRole('definition').map((el) => el.textContent)).toEqual([
    '3',
    '1',
    '1',
    '3',
  ])
  expect(
    screen.getByRole('progressbar', { name: 'Tiến độ Kiểu dữ liệu' }).getAttribute('value'),
  ).toBe('33')
  expect(screen.getByRole('link', { name: 'Bắt đầu học Cơ sở dữ liệu' }).getAttribute('href')).toBe(
    '/app/enrollments/' + id(2),
  )
  expect(screen.getByRole('link', { name: 'Xem lại Mạng máy tính' }).getAttribute('href')).toBe(
    '/app/enrollments/' + id(3),
  )
  next.focus()
  await user.keyboard('{Enter}')
  expect(router.state.location.pathname).toBe('/app/enrollments/' + id(1) + '/lessons/' + id(4))
})

it('handles both rolling window boundaries using the snapshot time without changing statistics', async () => {
  const { user, state } = openDashboard(started)
  const filter = await screen.findByRole('combobox', { name: 'Thời gian hoạt động' })
  expect(screen.getByText(/Đã ghi danh/)).toBeTruthy()
  await user.selectOptions(filter, '30')
  expect(screen.queryByText(/Đã ghi danh/)).toBeNull()
  expect(screen.getByText('Giao thức')).toBeTruthy()
  await user.selectOptions(filter, '7')
  expect(screen.queryByText('Giao thức')).toBeNull()
  expect(screen.getByText('Kiểu chuỗi')).toBeTruthy()
  expect(screen.getByText('33%')).toBeTruthy()
  expect(state.reads).toBe(1)
})

it('omits lesson actions and percentages for unavailable and empty courses', async () => {
  openDashboard({
    ...empty,
    stats: { ...empty.stats, enrolled: 2, unavailable: 1 },
    courses: [
      { id: id(1), title: 'Khóa tạm ẩn', progress: null },
      { id: id(2), title: 'Khóa trống', progress: { completed: 0, total: 0, percent: 0 } },
    ],
  })
  await screen.findByText('Tạm thời không khả dụng')
  expect(screen.getByText(/Có 1 khóa học tạm thời không khả dụng/)).toBeTruthy()
  expect(screen.getByText('Chưa có bài học')).toBeTruthy()
  expect(screen.getByText('Chưa có hoạt động để hiển thị.')).toBeTruthy()
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText(/hoàn thành tất cả/)).toBeNull()
  expect(document.querySelector('main a[href^="/app/enrollments/"]')).toBeNull()
})

it('lets a learner review a finished course without suggesting a completed lesson', async () => {
  openDashboard({
    ...empty,
    stats: { enrolled: 1, unavailable: 0, inProgress: 0, completedCourses: 1, completedLessons: 2 },
    courses: [started.courses[2]],
  })
  await screen.findByText('Bạn đã hoàn thành tất cả khóa học!')
  expect(screen.getByText('100%')).toBeTruthy()
  expect(screen.queryByRole('link', { name: /Tiếp tục học/ })).toBeNull()
})

it('removes cached links when access cannot be rechecked, then retries only the read', async () => {
  const { router, user, state } = openDashboard(started)
  await screen.findByText('Kiểu số')
  await act(() => router.navigate('/app/paths'))
  state.status = 403
  await act(() => router.navigate('/app'))
  await screen.findByRole('alert')
  expect(screen.queryByText('Kiểu số')).toBeNull()
  expect(screen.queryByText(/private error/)).toBeNull()
  state.status = 200
  state.data = empty
  await user.click(screen.getByRole('button', { name: 'Thử lại' }))
  await screen.findByText('Bạn chưa ghi danh khóa học nào.')
  expect(state.reads).toBe(3)
})

it('clears the prior learner overview when refresh switches identity', async () => {
  const { router, state } = openDashboard(started)
  await screen.findByText('Kiểu số')
  await act(() => router.navigate('/app/paths'))
  state.identity = 'Bình'
  state.data = empty
  await act(() => router.navigate('/app'))
  await screen.findByText('Xin chào, Bình!')
  await screen.findByText('Bạn chưa ghi danh khóa học nào.')
  expect(screen.queryByText('Kiểu số')).toBeNull()
  expect(screen.queryByText('Kiểu chuỗi')).toBeNull()
})
