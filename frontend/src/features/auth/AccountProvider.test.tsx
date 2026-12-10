// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { z } from 'zod'
import AppProviders from '../../app/providers/AppProviders'
import { useAuth } from './auth.context'
import { useAccount } from './account.context'

const user = {
  emailVerifiedAt: '2026-12-07T00:00:00.000Z',
  id: 'test-user',
  email: 'student@example.test',
  displayName: 'Test Student',
  avatarUrl: null,
  bio: null,
  preferences: {},
  role: 'STUDENT',
  status: 'ACTIVE',
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
}
const success = (data: unknown) => Response.json({ success: true, data })
const unauthorized = () =>
  Response.json(
    { success: false, error: { code: 'UNAUTHENTICATED', message: 'Authentication required.' } },
    { status: 401 },
  )
function Harness() {
  const auth = useAuth()
  const account = useAccount()
  return (
    <>
      <p>{auth.status}</p>
      <button
        onClick={() => {
          void account.login(user.email, 'Test-password-123').catch(() => undefined)
        }}
      >
        Login test
      </button>
      <button
        onClick={() => {
          void account.logout().catch(() => undefined)
        }}
      >
        Logout test
      </button>
      <button
        onClick={() => {
          void account.request('/users/me', z.object({ id: z.string() })).catch(() => undefined)
        }}
      >
        Profile test
      </button>
    </>
  )
}
beforeEach(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  localStorage.clear()
  sessionStorage.clear()
})
describe('Account provider', () => {
  it('restores a valid cookie session without browser token storage', async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(success({ user, accessToken: 'restored-access' }))
    vi.stubGlobal('fetch', mock)
    render(
      <AppProviders>
        <Harness />
      </AppProviders>,
    )
    await screen.findByText('authenticated')
    expect(mock).toHaveBeenCalledWith(
      'http://localhost:3000/api/v1/auth/refresh',
      expect.objectContaining({ credentials: 'include' }),
    )
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.length).toBe(0)
  })
  it('logs in, refreshes a rejected bearer once, and logs out', async () => {
    const mock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(success({ user, accessToken: 'first-access' }))
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(success({ user, accessToken: 'rotated-access' }))
      .mockResolvedValueOnce(success({ id: user.id }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', mock)
    render(
      <AppProviders>
        <Harness />
      </AppProviders>,
    )
    await screen.findByText('unauthenticated')
    fireEvent.click(screen.getByText('Login test'))
    await screen.findByText('authenticated')
    fireEvent.click(screen.getByText('Profile test'))
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(5))
    expect(new Headers(mock.mock.calls[2]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer first-access',
    )
    expect(new Headers(mock.mock.calls[4]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer rotated-access',
    )
    fireEvent.click(screen.getByText('Logout test'))
    await screen.findByText('unauthenticated')
    expect(mock.mock.calls[5]?.[1]?.credentials).toBe('include')
  })
})
