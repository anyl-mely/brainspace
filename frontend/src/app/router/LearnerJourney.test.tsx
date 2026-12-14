// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'
import { getPostLoginPath } from '../../features/auth/auth-policy'
import AppProviders from '../providers/AppProviders'
import { createAppRoutes } from './app-routes'

const id = '10000000-0000-4000-8000-000000000001'
const lesson = '10000000-0000-4000-8000-000000000002'
const detail = '/courses/' + id
const direct = '/app/enrollments/' + id + '/lessons/' + lesson
const email = 'learner@example.test'
const password = 'Fixture-password-123!'
const user = {
  id,
  email,
  displayName: 'Học viên',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: 'today',
  createdAt: 'today',
  updatedAt: 'today',
  preferences: {},
  avatarUrl: null,
  bio: null,
}
const grant = 'x'.repeat(43)
function start(path: string) {
  const calls: string[] = []
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const route = new URL(input).pathname.slice('/api/v1'.length)
      calls.push(route)
      const ok = (data: unknown) => Response.json({ success: true, data })
      switch (route) {
        case detail:
          return ok({
            id,
            title: 'Học TypeScript',
            category: 'Web',
            description: '',
            level: 'BEGINNER',
            status: 'PUBLISHED',
            createdAt: 'today',
            updatedAt: 'today',
            instructor: { displayName: 'GV' },
            chapterCount: 1,
          })
        case detail + '/enrollment':
          return ok(null)
        case '/auth/register':
        case '/auth/forgot-password':
          return ok({ accepted: true })
        case '/auth/verify-email':
        case '/auth/verify-reset-code':
          return ok({ grant })
        case '/auth/complete-registration':
          return ok({ id, email })
        case '/auth/reset-password':
          return new Response(null, { status: 204 })
        case '/auth/login':
          return ok({ user, accessToken: 'fixture' })
        case '/users/me':
          return ok(user)
        default:
          return Response.json(
            { success: false, error: { code: 'UNAUTHENTICATED', message: 'fixture' } },
            { status: 401 },
          )
      }
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] })
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  )
  return { router, calls }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function enter(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }))
}
async function follow(name: string) {
  fireEvent.click(await within(screen.getByRole('main')).findByRole('link', { name }))
}
async function login() {
  await screen.findByRole('heading', { name: 'Đăng nhập' })
  enter('Địa chỉ email', email)
  enter('Mật khẩu', password)
  await click('Đăng nhập')
}
it.each(['login', 'register', 'reset'])(
  'returns to detail via %s without enrolling',
  async (flow) => {
    const { router, calls } = start(detail + '?workspace=learning')
    await click('Đăng nhập để ghi danh')
    if (flow !== 'login') {
      const reset = flow === 'reset'
      await follow(reset ? 'Quên mật khẩu?' : 'Đăng ký')
      enter('Địa chỉ email', email)
      await click('Gửi mã xác thực')
      await screen.findByLabelText('Mã xác thực')
      enter('Mã xác thực', '123456')
      await click('Xác thực mã')
      await screen.findByLabelText('Mật khẩu mới')
      if (!reset) enter('Họ và tên', 'Học viên')
      enter('Mật khẩu mới', password)
      enter('Xác nhận mật khẩu', password)
      await click(reset ? 'Đặt lại mật khẩu' : 'Đăng ký')
      await screen.findByRole('heading', { name: /thành công/ })
      expect(router.state.location.state).toEqual({ returnTo: detail + '?workspace=learning' })
      expect(router.state.location.search).toBe('')
      expect(calls).toContain(reset ? '/auth/reset-password' : '/auth/complete-registration')
      await follow('Đăng nhập')
    }
    await login()
    expect(await screen.findByRole('button', { name: 'Ghi danh miễn phí' })).toBeTruthy()
    expect(router.state.location.pathname).toBe(detail)
    expect(calls).not.toContain(detail + '/enroll')
  },
)
it('restores the protected lesson after a failed session restore', async () => {
  const { router } = start(direct)
  await login()
  await screen.findByRole('heading', { name: 'Không gian học khóa học' })
  expect(router.state.location.pathname).toBe(direct)
})
it.each([
  '/app/unknown',
  '/app/%2e%2e/admin',
  '/app/%252f%252fevil.test',
  '/%2fexample.test',
  '/app/..%5cadmin',
  '/app/enrollments/abc',
  '/app/paths?token=fixture',
  '/app/paths#grant=fixture',
  '/app/paths?%72eturnTo=//evil.test',
  '/app/paths/../notes',
  '/app/paths//',
  '/app/paths\n',
  '/register',
  direct + '/other',
  '/admin/fake',
])('rejects malformed destinations %s', (returnTo) => {
  expect(getPostLoginPath('STUDENT', { returnTo })).toBe('/app')
})
it('isolates instructor, admin and learning routes', () => {
  expect(getPostLoginPath('ADMIN', { returnTo: direct })).toBe('/admin')
  expect(getPostLoginPath('INSTRUCTOR', { returnTo: direct })).toBe(direct)
  expect(getPostLoginPath('INSTRUCTOR', { returnTo: '/profile?workspace=learning' })).toBe(
    '/profile?workspace=learning',
  )
  expect(getPostLoginPath('ADMIN', { returnTo: '/admin/unknown' })).toBe('/admin')
})
