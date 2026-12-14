// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { onlineManager } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'

afterEach(() => {
  cleanup()
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function uuid(n: number) {
  return '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
}
const course = uuid(100)
const base = '/app/enrollments/' + course
const url = (n: number) => base + '/lessons/' + uuid(n)
const complete = 'Đánh dấu hoàn thành'
const undo = 'Hoàn tác hoàn thành'
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
function start({
  count = 2,
  completed = [],
  path = base,
}: { count?: number; completed?: number[]; path?: string } = {}) {
  const done = new Set(completed.map(uuid))
  const state = {
    reads: 0,
    writes: 0,
    lessons: 0,
    deny: 0,
    lost: false,
    offline: false,
    reject: false,
    missing: false,
    change: '',
    role: 'STUDENT',
    pause: Promise.resolve(),
  }
  let identity = 'original'
  const user = () => ({
    id: identity,
    role: state.role,
    email: 'reader@example.test',
    displayName: 'Reader',
    status: 'ACTIVE',
    emailVerifiedAt: 'today',
    createdAt: 'today',
    updatedAt: 'today',
    preferences: {},
    bio: null,
    avatarUrl: null,
  })
  const items = Array.from({ length: count }, (_, i) => ({
    id: uuid(i + 1),
    title: 'Bài số ' + (i + 1),
    sortOrder: i + 1,
  }))
  const ok = (data: unknown) => Response.json({ success: true, data })
  const fail = (status: number) =>
    Response.json(
      {
        success: false,
        error: { code: status === 401 ? 'UNAUTHENTICATED' : 'NOT_FOUND', message: 'fixture' },
      },
      { status },
    )
  const progress = () => (count ? Math.round((done.size / count) * 100) : 0)
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const route = new URL(input).pathname.slice('/api/v1'.length)
      if (route === '/auth/refresh') {
        if (state.change === 'expire') return fail(401)
        if (state.change === 'role') {
          state.role = 'INSTRUCTOR'
          done.clear()
        } else if (state.change) {
          identity = state.change
          done.clear()
        }
        return ok({ user: user(), accessToken: 'fixture-' + identity })
      }
      if (route === '/users/me') return ok(user())
      if (route === '/enrollments/me') {
        const items = [
          [false, 0, 0],
          [true, 0, 0],
          [true, 10, 0],
          [true, 200, 199],
          [true, 10, 10],
        ].map(([available, total, completed], i) => ({
          id: uuid(200 + i),
          available,
          total,
          completed,
          progress: [0, 0, 0, 99, 100][i],
          enrolledAt: 'today',
          course: {
            id: uuid(i + 1),
            status: 'PUBLISHED',
            title: 'Course ' + i,
            instructor: { displayName: 'Giảng viên' },
          },
        }))
        return ok({ items, pagination: { page: 1, limit: 20, total: items.length } })
      }
      if (route.endsWith('/progress')) {
        state.writes++
        await state.pause
        if (state.change) return fail(401)
        if (state.deny) return fail(state.deny)
        const id = route.split('/')[2]
        const completed = JSON.parse(String(init.body)).completed
        if (!state.reject) {
          if (completed) done.add(id)
          else done.delete(id)
        }
        if (state.lost || state.reject) throw new TypeError('lost')
        return ok({ completed, completedCount: done.size, total: count, progress: progress() })
      }
      if (state.deny) return fail(state.deny)
      if (state.offline) return fail(400)
      if (route.endsWith('/content')) {
        state.reads++
        return ok({
          id: course,
          title: 'TypeScript',
          status: 'PUBLISHED',
          canManage: false,
          total: count,
          progress: progress(),
          completedIds: [...done],
          chapters: [items.slice(0, 1), items.slice(1)].map((lessons, i) => ({
            id: uuid(101 + i),
            title: 'Chương ' + i,
            sortOrder: i,
            lessons,
          })),
        })
      }
      if (route.startsWith('/lessons/')) {
        state.lessons++
        if (state.missing) return fail(404)
        const item = items.find((item) => route.endsWith(item.id))!
        return ok({
          ...item,
          courseId: course,
          chapterId: uuid(101),
          canComplete: true,
          completed: done.has(item.id),
          markdown: 'Nội dung ' + identity + ' ' + item.sortOrder,
          videoUrl: null,
        })
      }
      return fail(404)
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/app', path] })
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { state, router, done }
}
it('replaces the course URL once, navigates a long curriculum by keyboard and focuses the selected heading', async () => {
  const user = userEvent.setup()
  const { router } = start({ count: 40, completed: [1] })
  await screen.findByText('Nội dung original 2')
  expect(router.state.location.pathname).toBe(url(2))
  const toggle = button('Nội dung khóa học')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  toggle.focus()
  await user.keyboard('{Enter}')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(button('Bài số 2, chưa hoàn thành').getAttribute('aria-current')).toBe('page')
  button('Bài số 1, đã hoàn thành').focus()
  await user.keyboard(' ')
  await screen.findByText('Nội dung original 1')
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Bài số 1' }))
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(button('Bài trước').disabled).toBe(true)
  fireEvent.click(button('Bài tiếp theo'))
  await screen.findByText('Nội dung original 2')
  fireEvent.click(button('Bài trước'))
  await screen.findByText('Nội dung original 1')
  await act(() => router.navigate(-1))
  expect(router.state.location.pathname).toBe(url(2))
  await act(() => router.navigate(1))
  expect(router.state.location.pathname).toBe(url(1))
  await act(() => router.navigate(-3))
  expect(router.state.location.pathname).toBe(url(2))
  await act(() => router.navigate(-1))
  expect(router.state.location.pathname).toBe('/app')
})
it('honors a direct lesson and blocks duplicates through complete and undo', async () => {
  const { router, state } = start({ path: url(2) })
  await screen.findByText('Nội dung original 2')
  let release!: () => void
  state.pause = new Promise((resolve) => {
    release = resolve
  })
  fireEvent.click(button(complete))
  await waitFor(() => expect(button(complete).disabled).toBe(true))
  fireEvent.click(button(complete))
  release()
  await screen.findByText('Đã hoàn thành bài học.')
  expect(state.writes).toBe(1)
  expect(router.state.location.pathname).toBe(url(2))
  fireEvent.click(button(undo))
  await screen.findByText('Đã hoàn tác hoàn thành.')
  expect(router.state.location.pathname).toBe(url(2))
  expect(state.writes).toBe(2)
})
it('reconciles lost responses by read without replaying a PATCH', async () => {
  const { state, router } = start()
  await screen.findByText('Nội dung original 1')
  state.lost = true
  fireEvent.click(button(complete))
  await screen.findByText(/Đã đồng bộ lại tiến độ/)
  expect(button(undo).disabled).toBe(false)
  expect(router.state.location.pathname).toBe(url(1))
  expect(state.writes).toBe(1)
  state.offline = true
  fireEvent.click(button(undo))
  await screen.findByText(/Chưa thể xác nhận tiến độ/)
  expect(screen.queryByText('Nội dung original 1')).toBeNull()
  state.offline = false
  fireEvent.click(button('Thử lại'))
  await screen.findByText('Nội dung original 1')
  expect(button(complete).disabled).toBe(false)
  expect(state.writes).toBe(2)
})
it('offers another explicit attempt if a failed write was not applied', async () => {
  const { state } = start()
  await screen.findByText('Nội dung original 1')
  state.reject = true
  fireEvent.click(button(complete))
  await screen.findByText(/Thay đổi chưa được ghi nhận/)
  expect(button(complete).disabled).toBe(false)
  expect(state.writes).toBe(1)
})
it('keeps pending feedback scoped when moving to another lesson', async () => {
  const { state } = start()
  await screen.findByText('Nội dung original 1')
  let release!: () => void
  state.pause = new Promise((resolve) => {
    release = resolve
  })
  state.reject = true
  fireEvent.click(button(complete))
  fireEvent.click(button('Bài tiếp theo'))
  await screen.findByText('Nội dung original 2')
  release()
  await waitFor(() => expect(button(complete).disabled).toBe(false))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(state.writes).toBe(1)
})
it.each([403, 404])('hides revoked content after a %s write', async (status) => {
  const { state } = start()
  await screen.findByText('Nội dung original 1')
  state.deny = status
  fireEvent.click(button(complete))
  await screen.findByText(/Khóa học không còn khả dụng/)
  expect(screen.queryByText('Nội dung original 1')).toBeNull()
  expect(screen.queryByRole('button', { name: complete })).toBeNull()
  expect(screen.getByRole('link', { name: /← Khóa học của tôi/ })).toBeTruthy()
})
it('rechecks the outline once on a missing lesson', async () => {
  const { state } = start({ path: url(1) })
  state.missing = true
  await screen.findByText(/Bài học không còn khả dụng/)
  await waitFor(() => expect(state.reads).toBe(2))
  expect(state.lessons).toBe(1)
  expect(screen.queryByRole('button', { name: complete })).toBeNull()
})
it.each(['second', 'expire'])('stops a write if refresh changes session to %s', async (change) => {
  const { state, router } = start({ completed: [1], path: url(1) })
  await screen.findByText('Nội dung original 1')
  state.change = change
  fireEvent.click(button(undo))
  if (change === 'expire') {
    await screen.findByRole('heading', { name: 'Đăng nhập' })
    expect(router.state.location.state).toEqual({ returnTo: url(1) })
  } else {
    await screen.findByText('Nội dung second 1')
    expect(button(complete).disabled).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  }
  expect(state.writes).toBe(1)
  expect(screen.queryByText('Nội dung original 1')).toBeNull()
})
it('opens a review lesson for a finished course', async () => {
  const { router } = start({ completed: [1, 2] })
  await screen.findByText('Nội dung original 1')
  expect(router.state.location.pathname).toBe(url(1))
  expect(button(undo).disabled).toBe(false)
})
it('distinguishes an empty course from a broken lesson URL', async () => {
  const { state } = start({ count: 0 })
  await screen.findByText('Chưa có bài học.')
  expect(state.lessons).toBe(0)
})
it('does not request lessons outside the curriculum', async () => {
  const { state } = start({ path: url(99) })
  await screen.findByText('Bài học không thuộc khóa học này.')
  expect(state.lessons).toBe(0)
  fireEvent.click(screen.getByRole('link', { name: 'Mở khóa học' }))
  await screen.findByText('Nội dung original 1')
})
it('offers actions only for the three learnable enrollment states', async () => {
  start({ path: '/app/enrollments' })
  await screen.findByText('Tạm thời không khả dụng')
  for (const label of ['Chưa có bài học', 'Chưa hoàn thành bài nào', 'Đang học', 'Đã hoàn thành'])
    expect(screen.getByText(label)).toBeTruthy()
  expect(
    screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/app/enrollments/')),
  ).toHaveLength(3)
  for (const [i, name] of ['Bắt đầu học', 'Tiếp tục học', 'Xem lại'].entries()) {
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe(
      '/app/enrollments/' + uuid(i + 3),
    )
  }
})
it('celebrates completion of a single lesson and permits undo in place', async () => {
  const { router } = start({ count: 1 })
  await screen.findByText('Nội dung original 1')
  fireEvent.click(button(complete))
  await screen.findByText('Bạn đã hoàn thành khóa học!')
  expect(screen.getByRole('link', { name: 'Về Khóa học của tôi' }).getAttribute('href')).toBe(
    '/app/enrollments',
  )
  expect(button('Bài tiếp theo').disabled).toBe(true)
  fireEvent.click(button(undo))
  await screen.findByText('Đã hoàn tác hoàn thành.')
  expect(screen.queryByText('Bạn đã hoàn thành khóa học!')).toBeNull()
  expect(router.state.location.pathname).toBe(url(1))
})
it('does not retry a PATCH on role change even when the id stays the same', async () => {
  const { state } = start({ completed: [1], path: url(1) })
  await screen.findByText('Nội dung original 1')
  state.change = 'role'
  fireEvent.click(button(undo))
  await screen.findByRole('button', { name: complete })
  expect(state.writes).toBe(1)
  expect(screen.queryByRole('alert')).toBeNull()
})
it('shows uncertainty while offline and resumes reads without replaying writes', async () => {
  const { state } = start()
  await screen.findByText('Nội dung original 1')
  state.lost = true
  act(() => onlineManager.setOnline(false))
  fireEvent.click(button(complete))
  await screen.findByText(/Hãy kết nối lại mạng/)
  expect(screen.queryByText(/Đã đồng bộ lại/)).toBeNull()
  act(() => onlineManager.setOnline(true))
  await screen.findByRole('button', { name: undo })
  expect(state.writes).toBe(1)
})
