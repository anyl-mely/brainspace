import { passwordPolicyHint } from '../auth/password-policy'
import { useOwnProfile } from './profile-data'
import { AvatarEditor, ProfileDetailsForm, ProfileSections } from './ProfileExperience'
import { Alert, Button, LoadingState, PageHeader, TextInput } from '../../components/ui/primitives'
import { fieldClass as field, panelClass as panel } from '../../components/ui/styles'
import { PasswordField } from '../../components/common/PasswordField'
import { useState, type FormEvent, type ReactNode } from 'react'
import { authReturnState } from '../auth/auth-policy'
import { Link, useLocation } from 'react-router'
import { RegistrationOtpPage } from './EmailPages'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import { useAccount } from '../auth/account.context'
import { describeError, passwordSchema } from '../auth/account.api'

function ErrorMessage({ error }: { error: unknown }) {
  return error ? <Alert tone="error">{describeError(error)}</Alert> : null
}
function Page({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className="space-y-5">
      <PageHeader title={title} description={description} />
      {children}
    </div>
  )
}
export function LoginPage() {
  const returnState = authReturnState(useLocation().state)
  const account = useAccount()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError(null)
    setPending(true)
    try {
      await account.login(email, password)
    } catch (e) {
      setError(e)
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="mx-auto max-w-lg">
      <Page title="Đăng nhập" description="Chào mừng bạn trở lại BrainSpace.">
        {returnState?.returnTo.startsWith('/app/instructor-application') && (
          <Alert tone="info">
            Đăng nhập lại để xem hồ sơ và quyền hiện tại. Khi hồ sơ được duyệt, các phiên trước đó
            sẽ kết thúc.
          </Alert>
        )}
        <form
          className={panel}
          onSubmit={(event) => {
            void submit(event)
          }}
        >
          <label className="block text-sm font-medium">
            Địa chỉ email
            <TextInput
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={pending}
            />
          </label>
          <PasswordField
            label="Mật khẩu"
            className={field}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={pending}
          />
          <ErrorMessage error={error} />
          <Button type="submit" fullWidth disabled={pending}>
            {pending ? 'Đang xử lý…' : 'Đăng nhập'}
          </Button>
          <p className="flex flex-wrap gap-4 text-sm text-indigo-600">
            <Link state={returnState} to="/resend-verification">
              Gửi lại mã xác thực
            </Link>
            <Link state={returnState} to="/forgot-password">
              Quên mật khẩu?
            </Link>
          </p>
          <p className="text-sm text-slate-600">
            Bạn chưa có tài khoản?{' '}
            <Link state={returnState} className="font-semibold text-indigo-600" to="/register">
              Đăng ký
            </Link>
          </p>
        </form>
      </Page>
    </div>
  )
}
export function RegisterPage() {
  return <RegistrationOtpPage />
}
export function LogoutButton() {
  const { logout } = useAccount()
  const mutation = useMutation({ mutationFn: logout })
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="secondary"
        type="button"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        {mutation.isPending ? 'Đang đăng xuất…' : 'Đăng xuất'}
      </Button>
      <ErrorMessage error={mutation.error} />
    </div>
  )
}
function PasswordForm() {
  const account = useAccount()
  const [currentPassword, setCurrent] = useState('')
  const [newPassword, setNew] = useState('')
  const [confirm, setConfirm] = useState('')
  const mutation = useMutation({
    mutationFn: async () => {
      passwordSchema.parse(currentPassword)
      passwordSchema.parse(newPassword)
      if (newPassword !== confirm || currentPassword === newPassword)
        throw new Error('Chọn mật khẩu khác mật khẩu hiện tại và xác nhận chính xác.')
      await account.request('/users/me/change-password', z.undefined(), {
        method: 'POST',
        credentials: 'include',
        json: { currentPassword, newPassword },
      })
    },
    onSuccess: account.clearLocalSession,
  })
  return (
    <form
      className={panel}
      onSubmit={(event) => {
        event.preventDefault()
        mutation.mutate()
      }}
    >
      <h2 className="text-lg font-bold">Đổi mật khẩu</h2>
      <p className="text-sm text-slate-500">
        Bạn sẽ được đăng xuất khỏi các phiên hiện tại. Hãy đăng nhập lại bằng mật khẩu mới.
      </p>
      <PasswordField
        label="Mật khẩu hiện tại"
        className={field}
        required
        autoComplete="current-password"
        value={currentPassword}
        onChange={(event) => setCurrent(event.target.value)}
      />
      <PasswordField
        hint={passwordPolicyHint}
        label="Mật khẩu mới"
        className={field}
        required
        autoComplete="new-password"
        value={newPassword}
        onChange={(event) => setNew(event.target.value)}
      />
      <PasswordField
        label="Xác nhận mật khẩu mới"
        className={field}
        required
        autoComplete="new-password"
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
      />
      <ErrorMessage error={mutation.error} />
      <Button type="submit" disabled={mutation.isPending}>
        Đổi mật khẩu
      </Button>
    </form>
  )
}
export function ProfilePage() {
  const query = useOwnProfile()
  return (
    <Page
      title="Hồ sơ cá nhân"
      description="Quản lý thông tin cá nhân, ảnh đại diện và bảo mật tài khoản."
    >
      {query.isPending && <LoadingState label="Đang tải hồ sơ…" />}
      <ErrorMessage error={query.error} />
      {query.isError && (
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch()
          }}
        >
          Thử lại
        </Button>
      )}
      {query.data && (
        <ProfileSections
          key={query.data.id}
          profile={
            <div className="space-y-5">
              <AvatarEditor user={query.data} />
              <ProfileDetailsForm user={query.data} />
            </div>
          }
          security={<PasswordForm />}
        />
      )}
    </Page>
  )
}
