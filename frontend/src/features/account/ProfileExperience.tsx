import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  Alert,
  Button,
  Panel,
  RoleBadge,
  TextInput,
  TextArea,
} from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { accountUserSchema, describeError, type AccountUser } from '../auth/account.api'
import { avatarFileError, managedAvatarVersion, ownProfileKey, useOwnAvatar } from './profile-data'
import { ProfileAvatar } from './ProfileAvatar'

// Two visible sections, same route/workspace. Preserve a draft when switching sections.
export function ProfileSections({
  profile,
  security,
}: {
  profile: ReactNode
  security: ReactNode
}) {
  const [section, setSection] = useState<'profile' | 'security'>('profile')
  return (
    <div className="space-y-5">
      <div
        role="group"
        aria-label="Cài đặt tài khoản"
        className="flex flex-wrap gap-2 border-b border-slate-200"
      >
        {(['profile', 'security'] as const).map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={section === value}
            onClick={() => setSection(value)}
            className={cx(
              'min-h-11 border-b-2 px-4 py-2 text-sm font-semibold',
              focusRing,
              section === value
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-600 hover:bg-slate-100',
            )}
          >
            {value === 'profile' ? 'Thông tin cá nhân' : 'Bảo mật'}
          </button>
        ))}
      </div>
      <div hidden={section !== 'profile'}>{profile}</div>
      <div hidden={section !== 'security'}>{security}</div>
    </div>
  )
}

export function ProfileDetailsForm({ user }: { user: AccountUser }) {
  const account = useAccount()
  const queryClient = useQueryClient()
  const [name, setName] = useState(user.displayName)
  const [bio, setBio] = useState(user.bio ?? '')
  const dirty = name !== user.displayName || bio !== (user.bio ?? '')
  const mutation = useMutation({
    mutationFn: () =>
      account.request('/users/me', accountUserSchema, {
        method: 'PATCH',
        json: {
          displayName: z.string().trim().min(1).max(100).parse(name),
          bio: z.string().max(2000).parse(bio) || null,
        },
      }),
    onSuccess: async (updated) => {
      setName(updated.displayName)
      setBio(updated.bio ?? '')
      // Invalidate existing owner-scoped cache; do not repopulate it after logout.
      await queryClient.invalidateQueries({ queryKey: ownProfileKey(user.id), exact: true })
    },
  })
  function reset() {
    setName(user.displayName)
    setBio(user.bio ?? '')
    mutation.reset()
  }
  return (
    <form
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      onSubmit={(event) => {
        event.preventDefault()
        if (dirty && !mutation.isPending) mutation.mutate()
      }}
    >
      <h2 className="text-lg font-bold">Thông tin cá nhân</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Địa chỉ email
          <TextInput value={user.email} readOnly aria-describedby="profile-email-note" />
        </label>
        <div className="space-y-2 text-sm">
          <p className="font-medium">Vai trò</p>
          <RoleBadge role={user.role} />
          {user.emailVerifiedAt && <p className="text-xs text-green-800">Email đã xác thực</p>}
        </div>
      </div>
      <p id="profile-email-note" className="text-xs text-slate-500">
        Email đăng nhập không thể chỉnh sửa ở đây.
      </p>
      <label className="block text-sm font-medium">
        Họ và tên
        <TextInput
          autoComplete="name"
          required
          maxLength={100}
          value={name}
          disabled={mutation.isPending}
          onChange={(event) => {
            setName(event.target.value)
            mutation.reset()
          }}
        />
      </label>
      <label className="block text-sm font-medium">
        Giới thiệu bản thân
        <TextArea
          rows={4}
          maxLength={2000}
          value={bio}
          disabled={mutation.isPending}
          onChange={(event) => {
            setBio(event.target.value)
            mutation.reset()
          }}
        />
      </label>
      <p className="text-right text-xs text-slate-500">{bio.length}/2000 ký tự</p>
      {mutation.error && <Alert tone="error">{describeError(mutation.error)}</Alert>}
      {mutation.isSuccess && <Alert tone="success">Đã lưu thông tin cá nhân.</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" busy={mutation.isPending} disabled={!dirty}>
          {mutation.isPending ? 'Đang lưu…' : 'Lưu thay đổi'}
        </Button>
        <Button variant="secondary" disabled={!dirty || mutation.isPending} onClick={reset}>
          Hủy thay đổi
        </Button>
        {dirty && <span className="text-xs text-amber-800">Có thay đổi chưa lưu</span>}
      </div>
    </form>
  )
}

type Selection = { file: File; preview: string }
export function AvatarEditor({ user }: { user: AccountUser }) {
  const account = useAccount()
  const queryClient = useQueryClient()
  const avatar = useOwnAvatar(user)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [inputError, setInputError] = useState('')
  const preview = selection?.preview
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )
  const mutation = useMutation({
    mutationFn: (action: { type: 'upload'; file: File } | { type: 'remove' }) =>
      action.type === 'upload'
        ? account.request('/users/me/avatar', accountUserSchema, {
            method: 'POST',
            body: action.file,
            headers: { 'Content-Type': action.file.type },
          })
        : account.request('/users/me/avatar', accountUserSchema, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ownProfileKey(user.id), exact: true })
      setSelection(null)
    },
  })
  function choose(file: File | undefined) {
    if (!file) return
    mutation.reset()
    setInputError('')
    const error = avatarFileError(file)
    if (error) {
      setInputError(error)
      setSelection(null)
      return
    }
    setSelection({ file, preview: URL.createObjectURL(file) })
  }
  const legacy = Boolean(user.avatarUrl && !managedAvatarVersion(user.avatarUrl))
  return (
    <Panel>
      <h2 className="text-lg font-bold">Ảnh đại diện</h2>
      <div className="flex flex-wrap items-start gap-4 sm:gap-6">
        <ProfileAvatar size="lg" name={user.displayName} src={preview ?? avatar.data} />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="break-words font-semibold">{user.displayName}</p>
          <p className="text-sm text-slate-600">
            Chọn ảnh JPG, PNG hoặc WebP, tối đa 2 MB. Ảnh được cắt vuông và chuẩn hóa khi tải lên.
          </p>
          <label className="block text-sm font-medium">
            Chọn ảnh mới
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={mutation.isPending}
              className="mt-1 block w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:font-medium file:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
              onChange={(event) => {
                choose(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </label>
          {selection && (
            <p className="break-all text-xs text-slate-600">
              Ảnh xem trước: {selection.file.name} (chưa lưu).
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {selection && (
              <>
                <Button
                  busy={mutation.isPending}
                  onClick={() => mutation.mutate({ type: 'upload', file: selection.file })}
                >
                  Lưu ảnh đại diện
                </Button>
                <Button
                  variant="secondary"
                  disabled={mutation.isPending}
                  onClick={() => {
                    setSelection(null)
                    setInputError('')
                    mutation.reset()
                  }}
                >
                  Hủy chọn ảnh
                </Button>
              </>
            )}
            {user.avatarUrl && !selection && (
              <Button
                variant="danger"
                busy={mutation.isPending}
                onClick={() => {
                  if (window.confirm('Bạn có chắc muốn xóa ảnh đại diện?'))
                    mutation.mutate({ type: 'remove' })
                }}
              >
                Xóa ảnh đại diện
              </Button>
            )}
          </div>
        </div>
      </div>
      {legacy && (
        <Alert tone="info">
          Ảnh từ đường dẫn cũ không được tải tự động để bảo vệ quyền riêng tư. Bạn có thể tải ảnh
          mới hoặc xóa đường dẫn cũ.
        </Alert>
      )}
      {avatar.isError && (
        <Alert tone="info">
          Chưa thể tải ảnh hiện tại. Bạn có thể thử lại hoặc thay ảnh mới.{' '}
          <Button
            variant="ghost"
            onClick={() => {
              void avatar.refetch()
            }}
          >
            Thử lại
          </Button>
        </Alert>
      )}
      {inputError && <Alert tone="error">{inputError}</Alert>}
      {mutation.error && <Alert tone="error">{describeError(mutation.error)}</Alert>}
      {mutation.isSuccess && (
        <Alert tone="success">
          {mutation.variables?.type === 'remove'
            ? 'Đã xóa ảnh đại diện.'
            : 'Đã cập nhật ảnh đại diện.'}
        </Alert>
      )}
    </Panel>
  )
}
