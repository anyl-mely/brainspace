// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'

import { cleanup, render, screen } from '@testing-library/react'

import { MemoryRouter } from 'react-router'

import AppProviders from '../providers/AppProviders'
import { AuthContext } from '../../features/auth/auth.context'

import type { AuthState, UserRole } from '../../features/auth/auth.types'

import { getPostLoginPath } from '../../features/auth/auth-policy'

import { AppRoutes } from './AppRouter'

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
        <MemoryRouter initialEntries={[entry]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    </AppProviders>,
  )
}

afterEach(() => {
  cleanup()
})

describe('Authentication and authorization', () => {
  it('allows guest access to the course catalog', async () => {
    renderRoutes('/courses')

    expect(
      await screen.findByRole('heading', {
        name: 'Course catalog',
      }),
    ).toBeTruthy()
  })

  it.each(['/app', '/app/paths', '/instructor', '/admin', '/profile'])(
    'redirects guest from %s to login',
    async (path) => {
      renderRoutes(path)

      expect(
        await screen.findByRole('heading', {
          name: 'Sign in',
        }),
      ).toBeTruthy()
    },
  )

  it('does not render protected content while checking session', async () => {
    renderRoutes('/app', checking)

    expect(await screen.findByText('Checking your session...')).toBeTruthy()

    expect(
      screen.queryByRole('heading', {
        name: 'Dashboard',
      }),
    ).toBeNull()
  })

  it.each<[UserRole, string, string]>([
    ['STUDENT', '/app', 'Dashboard'],
    ['STUDENT', '/profile', 'My profile'],
    ['INSTRUCTOR', '/app', 'Dashboard'],
    ['INSTRUCTOR', '/instructor/courses', 'My courses'],
    ['ADMIN', '/admin', 'Admin dashboard'],
    ['ADMIN', '/profile', 'My profile'],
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
        name: '403 — Access denied',
      }),
    ).toBeTruthy()
  })

  it.each<[UserRole, string]>([
    ['STUDENT', 'Dashboard'],
    ['INSTRUCTOR', 'My courses'],
    ['ADMIN', 'Admin dashboard'],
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
        name: 'Dashboard',
      }),
    ).toBeTruthy()
  })

  it('restores an allowed return path', async () => {
    renderRoutes('/login', authenticated('STUDENT'), { returnTo: '/app/paths' })

    expect(
      await screen.findByRole('heading', {
        name: 'Learning paths',
      }),
    ).toBeTruthy()
  })

  it('rejects a return path requiring another role', async () => {
    renderRoutes('/login', authenticated('STUDENT'), { returnTo: '/admin/users' })

    expect(
      await screen.findByRole('heading', {
        name: 'Dashboard',
      }),
    ).toBeTruthy()
  })

  it('keeps the default application provider fail-closed', async () => {
    render(
      <AppProviders>
        <MemoryRouter initialEntries={['/admin']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Sign in',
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
