// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import AppProviders from '../../app/providers/AppProviders'
import { createAppRoutes } from '../../app/router/app-routes'

const course = {
  id: '10000000-0000-4000-8000-000000000001',
  title: 'C# & JS',
  description: 'Web',
  category: 'Web',
  level: 'BEGINNER',
  instructor: { displayName: 'Teacher' },
  status: 'PUBLISHED',
  chapterCount: 1,
  createdAt: 'today',
  updatedAt: 'today',
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function show(search = '', instructor = false) {
  const state = { empty: false, fail: false, queries: [] as URLSearchParams[] }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const { pathname, searchParams } = new URL(input)
      const ok = (data: unknown) => Response.json({ success: true, data })
      const error = (status: number) =>
        Response.json(
          { success: false, error: { code: 'FIXTURE', message: 'fixture' } },
          { status },
        )
      if (pathname.endsWith('/auth/refresh')) {
        if (!instructor) return error(401)
        return ok({
          accessToken: 'fixture',
          user: {
            id: 'instructor',
            role: 'INSTRUCTOR',
            email: 'teacher@example.test',
            displayName: 'Teacher',
            status: 'ACTIVE',
            avatarUrl: null,
            bio: null,
            preferences: {},
            createdAt: 'today',
            updatedAt: 'today',
            emailVerifiedAt: 'today',
          },
        })
      }
      if (pathname.endsWith('/courses')) {
        state.queries.push(searchParams)
        if (state.fail) return error(400)
        const page = Number(searchParams.get('page'))
        const total = state.empty || searchParams.get('search') === 'missing' ? 0 : 21
        return ok({
          items: total && page <= 2 ? [course] : [],
          pagination: { page, limit: 20, total },
        })
      }
      if (pathname.endsWith(course.id)) return ok(course)
      if (pathname.endsWith('/enrollment')) return ok(null)
      return error(404)
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: ['/courses' + search] })
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { state, router }
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
it('applies filters, paginates and preserves the instructor context on reset and history navigation', async () => {
  const { router, state } = show('?workspace=learning', true)
  await screen.findByText(course.title)
  for (const [label, value] of [
    ['Tìm kiếm', ' C# & JS '],
    ['Danh mục', 'Web'],
    ['Trình độ', 'BEGINNER'],
  ])
    fireEvent.change(field(label), { target: { value } })
  expect(state.queries).toHaveLength(1)
  click('Áp dụng')
  await screen.findByText(course.title)
  expect(Object.fromEntries(state.queries.at(-1)!)).toEqual({
    page: '1',
    limit: '20',
    search: 'C# & JS',
    category: 'Web',
    level: 'BEGINNER',
  })
  click('Sau')
  await screen.findByText(/Trang 2\/2/)
  const applied = router.state.location.search
  expect(new URLSearchParams(applied).get('workspace')).toBe('learning')
  fireEvent.click(screen.getByRole('link', { name: 'Xem chi tiết' }))
  await screen.findByRole('heading', { name: 'Chi tiết khóa học' })
  expect(router.state.location.search).toBe(applied)
  fireEvent.click(screen.getByRole('link', { name: '← Khám phá khóa học' }))
  await screen.findByText(/Trang 2\/2/)
  expect(field('Tìm kiếm').value).toBe('C# & JS')
  fireEvent.change(field('Danh mục'), { target: { value: 'Frontend' } })
  click('Áp dụng')
  await screen.findByText(/Trang 1\/2/)
  expect(state.queries.at(-1)?.get('category')).toBe('Frontend')
  click('Xóa lọc')
  await waitFor(() => expect(router.state.location.search).toBe('?workspace=learning'))
  expect(field('Tìm kiếm').value).toBe('')
  await act(() => router.navigate(-2))
  expect(router.state.location.search).toBe(applied)
  expect(field('Danh mục').value).toBe('Web')
  await act(() => router.navigate(1))
  expect(field('Danh mục').value).toBe('Frontend')
})
it('loads a shared URL and recovers from a page beyond the last result', async () => {
  const { router } = show('?page=4&search=Web&category=Web&level=BEGINNER')
  await screen.findByText('Trang này không còn kết quả.')
  expect(field('Trình độ').value).toBe('BEGINNER')
  click('Về trang đầu')
  await screen.findByText(course.title)
  expect(router.state.location.search).toBe('?search=Web&category=Web&level=BEGINNER')
})
it('drops invalid and repeated parameters before querying', async () => {
  const { router, state } = show(
    '?page=1001&search=a&search=b&category=%00&level=bad&workspace=learning&limit=500&other=x',
  )
  await screen.findByText(course.title)
  await waitFor(() => expect(router.state.location.search).toBe(''))
  expect(Object.fromEntries(state.queries[0])).toEqual({ page: '1', limit: '20' })
})
it('distinguishes filtered zero, empty catalog and retryable errors', async () => {
  const { state } = show('?search=missing')
  await screen.findByText('Không tìm thấy khóa học phù hợp.')
  state.empty = true
  click('Xem toàn bộ danh mục')
  await screen.findByText('Chưa có khóa học công khai.')
  state.fail = true
  fireEvent.change(field('Tìm kiếm'), { target: { value: 'Web' } })
  click('Áp dụng')
  await screen.findByRole('alert')
  expect(screen.queryByText('Chưa có khóa học công khai.')).toBeNull()
  state.empty = false
  state.fail = false
  click('Thử lại')
  await screen.findByText(course.title)
})
