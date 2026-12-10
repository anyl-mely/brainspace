// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { z } from 'zod'
import { AccountContext, type AccountActions } from '../auth/account.context'
import { AuthContext } from '../auth/auth.context'
import type { AccountRequestOptions, AccountUser } from '../auth/account.api'
import { AccountIdentity } from './AccountIdentity'
import { ProfileAvatar } from './ProfileAvatar'
import { AvatarEditor, ProfileDetailsForm, ProfileSections } from './ProfileExperience'
import {
  avatarFileError,
  managedAvatarVersion,
  MAX_AVATAR_INPUT,
  useOwnProfile,
} from './profile-data'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const version = '00000000-0000-4000-8000-000000000002'
const reference = `/api/v1/users/me/avatar/${version}`
const user: AccountUser = {
  id: 'profile-test-user',
  email: 'profile@example.test',
  emailVerifiedAt: '2026-12-07T00:00:00.000Z',
  displayName: 'Nguyễn An',
  avatarUrl: null,
  bio: 'Học tập',
  preferences: { language: 'vi' },
  role: 'STUDENT',
  status: 'ACTIVE',
  createdAt: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
}
function ProfileFixture() {
  const profile = useOwnProfile()
  return (
    <>
      <AccountIdentity role="STUDENT" />
      {profile.data && (
        <>
          <AvatarEditor user={profile.data} />
          <ProfileDetailsForm user={profile.data} />
        </>
      )}
    </>
  )
}
function renderProfile(initial: AccountUser = user) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
  })
  let current = { ...initial }
  const calls: { path: string; options: AccountRequestOptions | undefined }[] = []
  const actions: AccountActions = {
    login: async () => {},
    register: async () => {},
    logout: async () => {},
    clearLocalSession: () => {},
    async request<T>(
      path: string,
      schema: z.ZodType<T>,
      options?: AccountRequestOptions,
    ): Promise<T> {
      calls.push({ path, options })
      if (path === '/users/me' && options?.method === 'PATCH')
        current = { ...current, ...(options.json as Partial<AccountUser>) }
      else if (path === '/users/me/avatar' && options?.method === 'POST')
        current = { ...current, avatarUrl: reference }
      else if (path === '/users/me/avatar' && options?.method === 'DELETE')
        current = { ...current, avatarUrl: null }
      else if (path === `/users/me/avatar/${version}`)
        return schema.parse({ contentType: 'image/webp', base64: 'UklGRg==' })
      return schema.parse(current)
    },
  }
  const result = render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{ status: 'authenticated', user: { id: initial.id, role: initial.role } }}
      >
        <AccountContext.Provider value={actions}>
          <ProfileFixture />
        </AccountContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { ...result, calls, current: () => current }
}

describe('Profile experience', () => {
  it('accepts only supported small files and recognizes only managed references', () => {
    expect(avatarFileError({ type: 'image/png', size: 1 })).toBeNull()
    expect(avatarFileError({ type: 'image/svg+xml', size: 10 })).toBeTruthy()
    expect(avatarFileError({ type: 'image/png', size: 0 })).toBeTruthy()
    expect(avatarFileError({ type: 'image/png', size: MAX_AVATAR_INPUT + 1 })).toBeTruthy()
    expect(managedAvatarVersion(reference)).toBe(version)
    expect(managedAvatarVersion('https://third-party.example/avatar.png')).toBeNull()
  })
  it('does not render an external URL and falls back after a broken image', () => {
    const { container, rerender } = render(
      <ProfileAvatar name="Nguyễn An" src="https://third-party.example/image" />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('NA')).toBeTruthy()
    rerender(<ProfileAvatar name="Nguyễn An" src="data:image/webp;base64,UklGRg==" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('NA')).toBeTruthy()
  })
  it('switches sections without discarding a draft', () => {
    render(
      <ProfileSections
        profile={<input aria-label="Tên thử" defaultValue="An" />}
        security={<p>Đổi mật khẩu</p>}
      />,
    )
    fireEvent.change(screen.getByLabelText('Tên thử'), { target: { value: 'Tên mới' } })
    fireEvent.click(screen.getByRole('button', { name: 'Bảo mật' }))
    expect(screen.getByRole('button', { name: 'Bảo mật' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Thông tin cá nhân' }))
    expect((screen.getByLabelText('Tên thử') as HTMLInputElement).value).toBe('Tên mới')
  })
  it('updates the profile and header from one shared cache without writing avatarUrl or preferences', async () => {
    const { calls, current } = renderProfile()
    const field = await screen.findByLabelText('Họ và tên')
    expect((screen.getByLabelText('Địa chỉ email') as HTMLInputElement).readOnly).toBe(true)
    fireEvent.change(field, { target: { value: 'Tên mới' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))
    await screen.findByText('Đã lưu thông tin cá nhân.')
    await waitFor(() => expect(screen.getByTitle('Tên mới')).toBeTruthy())
    expect(calls.find((call) => call.options?.method === 'PATCH')?.options?.json).toEqual({
      displayName: 'Tên mới',
      bio: 'Học tập',
    })
    expect(current().preferences).toEqual(user.preferences)
  })
  it('rejects invalid files locally without sending an upload', async () => {
    const { calls } = renderProfile()
    fireEvent.change(await screen.findByLabelText('Chọn ảnh mới'), {
      target: { files: [new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' })] },
    })
    expect(await screen.findByText('Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.')).toBeTruthy()
    expect(calls.some((call) => call.path === '/users/me/avatar')).toBe(false)
  })
  it('uploads a selected file and synchronizes the header avatar after success', async () => {
    const create = vi.fn(() => 'blob:profile-preview')
    const revoke = vi.fn()
    const NativeURL = globalThis.URL
    class PreviewURL extends NativeURL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    }
    vi.stubGlobal('URL', PreviewURL)
    const { calls, container } = renderProfile()
    const file = new File(['test-bytes'], 'profile.png', { type: 'image/png' })
    fireEvent.change(await screen.findByLabelText('Chọn ảnh mới'), { target: { files: [file] } })
    expect(container.querySelector('img[src="blob:profile-preview"]')).toBeTruthy()
    expect(calls.some((call) => call.options?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Lưu ảnh đại diện' }))
    await screen.findByText('Đã cập nhật ảnh đại diện.')
    await waitFor(() =>
      expect(container.querySelectorAll('img[src^="data:image/webp;base64,"]').length).toBe(2),
    )
    expect(calls.find((call) => call.options?.method === 'POST')?.options?.body).toBe(file)
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:profile-preview'))
  })
  it('does not fetch an old third-party URL and permits explicit removal', async () => {
    const { calls, container, current } = renderProfile({
      ...user,
      avatarUrl: 'https://example.test/old.png',
    })
    await screen.findByText(/Ảnh từ đường dẫn cũ/)
    expect(container.querySelector('img')).toBeNull()
    expect(calls.some((call) => call.path.includes('/avatar'))).toBe(false)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Xóa ảnh đại diện' }))
    await screen.findByText('Đã xóa ảnh đại diện.')
    expect(current().avatarUrl).toBeNull()
  })
})
