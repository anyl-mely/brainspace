// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { cleanup, render, screen, within } from '@testing-library/react'

import { createMemoryRouter, RouterProvider } from 'react-router'

import AppProviders from '../providers/AppProviders'
import { AuthContext } from '../../features/auth/auth.context'

import type { AuthState, UserRole } from '../../features/auth/auth.types'

import { getPostLoginPath } from '../../features/auth/auth-policy'

import { createAppRoutes } from './app-routes'

const guest: AuthState = {
  status: 'unauthenticated',
  user: null,
}

const checking: AuthState = {
  status: 'checking',
  user: null,
}

function authenticated(role: UserRole): AuthState {
  return {
    status: 'authenticated',
    user: {
      id: 'test-user',
      role,
    },
  }
}

function renderRoutes(path: string, auth: AuthState = guest, state?: unknown) {
  const entry = state === undefined ? path : { pathname: path, state }

  return render(
    <AppProviders>
      <AuthContext.Provider value={auth}>
        <RouterProvider
          router={createMemoryRouter(createAppRoutes(), { initialEntries: [entry] })}
        />
      </AuthContext.Provider>
    </AppProviders>,
  )
}

beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async () =>
      Response.json(
        {
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' },
        },
        { status: 401 },
      ),
    ),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Authentication and authorization', () => {
  it('allows guest access to the course catalog', async () => {
    renderRoutes('/courses')

    expect(
      await screen.findByRole('heading', {
        name: 'Khám phá khóa học',
      }),
    ).toBeTruthy()
  })

  it.each(['/app', '/app/paths', '/instructor', '/admin', '/profile'])(
    'redirects guest from %s to login',
    async (path) => {
      renderRoutes(path)

      expect(
        await screen.findByRole('heading', {
          name: 'Đăng nhập',
        }),
      ).toBeTruthy()
    },
  )

  it('does not render protected content while checking session', async () => {
    renderRoutes('/app', checking)

    expect(await screen.findByText('Đang kiểm tra phiên đăng nhập…')).toBeTruthy()

    expect(
      screen.queryByRole('heading', {
        name: 'Tổng quan học tập',
      }),
    ).toBeNull()
  })

  it.each<[UserRole, string, string]>([
    ['STUDENT', '/app', 'Tổng quan học tập'],
    ['STUDENT', '/profile', 'Hồ sơ cá nhân'],
    ['INSTRUCTOR', '/app', 'Tổng quan học tập'],
    ['INSTRUCTOR', '/instructor/courses', 'Khóa học của tôi'],
    ['ADMIN', '/admin', 'Tổng quan quản trị'],
    ['ADMIN', '/profile', 'Hồ sơ cá nhân'],
  ])('allows %s to access %s', async (role, path, title) => {
    renderRoutes(path, authenticated(role))

    expect(
      await screen.findByRole('heading', {
        name: title,
      }),
    ).toBeTruthy()
  })

  it.each<[UserRole, string]>([
    ['STUDENT', '/instructor'],
    ['STUDENT', '/admin'],
    ['INSTRUCTOR', '/admin'],
    ['ADMIN', '/app'],
    ['ADMIN', '/instructor'],
  ])('denies %s access to %s', async (role, path) => {
    renderRoutes(path, authenticated(role))

    expect(
      await screen.findByRole('heading', {
        name: 'Không có quyền truy cập',
      }),
    ).toBeTruthy()
  })

  it.each<[UserRole, string]>([
    ['STUDENT', 'Tổng quan học tập'],
    ['INSTRUCTOR', 'Khóa học của tôi'],
    ['ADMIN', 'Tổng quan quản trị'],
  ])('redirects authenticated %s away from login', async (role, title) => {
    renderRoutes('/login', authenticated(role))

    expect(
      await screen.findByRole('heading', {
        name: title,
      }),
    ).toBeTruthy()
  })

  it('redirects authenticated users away from register', async () => {
    renderRoutes('/register', authenticated('STUDENT'))

    expect(
      await screen.findByRole('heading', {
        name: 'Tổng quan học tập',
      }),
    ).toBeTruthy()
  })

  it.each(['STUDENT', 'INSTRUCTOR'] as const)(
    'exposes working learning actions on the %s landing',
    async (role) => {
      renderRoutes(
        '/login',
        authenticated(role),
        role === 'INSTRUCTOR' ? { returnTo: '/app' } : undefined,
      )
      await screen.findByRole('heading', { name: 'Tổng quan học tập' })
      const main = within(screen.getByRole('main'))
      expect(main.getByRole('link', { name: 'Khóa học của tôi' }).getAttribute('href')).toBe(
        '/app/enrollments',
      )
      expect(main.getByRole('link', { name: 'Khám phá khóa học' }).getAttribute('href')).toBe(
        role === 'INSTRUCTOR' ? '/courses?workspace=learning' : '/courses',
      )
    },
  )
  it('restores an allowed return path', async () => {
    renderRoutes('/login', authenticated('STUDENT'), { returnTo: '/app/paths' })

    expect(
      await screen.findByRole('heading', {
        name: 'Lộ trình học tập',
      }),
    ).toBeTruthy()
  })

  it('rejects a return path requiring another role', async () => {
    renderRoutes('/login', authenticated('STUDENT'), { returnTo: '/admin/users' })

    expect(
      await screen.findByRole('heading', {
        name: 'Tổng quan học tập',
      }),
    ).toBeTruthy()
  })

  it('keeps the default application provider fail-closed', async () => {
    render(
      <AppProviders>
        <RouterProvider
          router={createMemoryRouter(createAppRoutes(), { initialEntries: ['/admin'] })}
        />
      </AppProviders>,
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Đăng nhập',
      }),
    ).toBeTruthy()
  })
})

describe('Return path validation', () => {
  it.each([
    'https://external.example',
    '//external.example',
    '/\\external.example',
    '/login',
    '/app/../admin',
  ])('rejects unsafe or unauthorized path %s', (path) => {
    expect(
      getPostLoginPath('STUDENT', {
        returnTo: path,
      }),
    ).toBe('/app')
  })

  it('preserves an allowed internal query and hash', () => {
    expect(
      getPostLoginPath('STUDENT', {
        returnTo: '/app/paths?page=2#list',
      }),
    ).toBe('/app/paths?page=2#list')
  })
})

describe('v4.5 audit route guards', () => {
  it.each([
    [null, 'Đăng nhập'],
    ['STUDENT', 'Không có quyền truy cập'],
    ['INSTRUCTOR', 'Không có quyền truy cập'],
    ['ADMIN', 'Nhật ký quản trị'],
  ] as const)('enforces audit access for %s', async (role, title) => {
    renderRoutes('/admin/audit-logs', role ? authenticated(role) : guest)
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
  })
})

describe('M2-B unified course routes', () => {
  const id = '10000000-0000-4000-8000-000000000001'
  it.each([
    ['STUDENT', `/instructor/courses/${id}/edit`],
    ['STUDENT', `/admin/courses/${id}`],
    ['INSTRUCTOR', '/admin/course-audit-logs'],
    ['ADMIN', `/app/enrollments/${id}`],
  ] as const)('denies %s to %s', async (role, path) => {
    renderRoutes(path, authenticated(role))
    expect(await screen.findByRole('heading', { name: 'Không có quyền truy cập' })).toBeTruthy()
  })
  it.each([
    ['INSTRUCTOR', `/instructor/courses/${id}/edit`, 'Quản lý khóa học'],
    ['ADMIN', `/admin/courses/${id}`, 'Chi tiết kiểm duyệt'],
    ['STUDENT', `/app/enrollments/${id}`, 'Không gian học khóa học'],
  ] as const)('allows %s at %s', async (role, path, title) => {
    renderRoutes(path, authenticated(role))
    expect(await screen.findByRole('heading', { name: title })).toBeTruthy()
  })
  it('opens the Course tab of the unified audit page from the legacy Admin route', async () => {
    renderRoutes('/admin/course-audit-logs', authenticated('ADMIN'))
    expect(await screen.findByRole('heading', { name: 'Nhật ký quản trị' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Khóa học' }).getAttribute('aria-selected')).toBe('true')
  })
  it('returns from login to a safe public course detail', () => {
    expect(getPostLoginPath('STUDENT', { returnTo: `/courses/${id}` })).toBe(`/courses/${id}`)
    expect(getPostLoginPath('INSTRUCTOR', { returnTo: `/courses/${id}?workspace=learning` })).toBe(
      `/courses/${id}?workspace=learning`,
    )
    expect(getPostLoginPath('STUDENT', { returnTo: '//evil.example/courses/' + id })).toBe('/app')
    expect(getPostLoginPath('STUDENT', { returnTo: '/courses/not-a-uuid' })).toBe('/app')
  })
})
