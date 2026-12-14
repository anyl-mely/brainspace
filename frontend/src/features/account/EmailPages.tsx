import { passwordPolicyHint } from '../auth/password-policy'
import { Alert, Button, TextInput } from '../../components/ui/primitives'
import { cx, fieldClass as field, panelClass } from '../../components/ui/styles'
import { PasswordField } from '../../components/common/PasswordField'
import { useEffect, useState, type FormEvent } from 'react'
import { authReturnState } from '../auth/auth-policy'
import { Link, useLocation } from 'react-router'
import { z } from 'zod'
import { apiRequest } from '../../lib/api/api-client'
import { ApiError } from '../../lib/api/api-error'
import { describeError, emailSchema, passwordSchema } from '../auth/account.api'
import { useAccount } from '../auth/account.context'

const panel = cx(panelClass, 'mx-auto max-w-lg')

const accepted = z.object({ accepted: z.literal(true) })
const grantSchema = z.object({ grant: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
const otpSchema = z.string().regex(/^\d{6}$/, 'Vui lòng nhập đúng 6 chữ số.')
const generic =
  'Yêu cầu đã được tiếp nhận. Nếu địa chỉ email đủ điều kiện, hệ thống sẽ xử lý yêu cầu gửi mã. Hãy kiểm tra Hộp thư đến và Thư rác.'
function remaining(until: number, now: number) {
  return Math.max(0, Math.ceil((until - now) / 1000))
}
function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
function OtpFlow({ reset, resend }: { reset: boolean; resend: boolean }) {
  const returnState = authReturnState(useLocation().state)
  const { clearLocalSession } = useAccount()
  const [stage, setStage] = useState<'email' | 'code' | 'complete' | 'done'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [grant, setGrant] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [resendUntil, setResendUntil] = useState(0)
  const [grantEstimateUntil, setGrantEstimateUntil] = useState(0)
  const grantInvalid = stage === 'complete' && !grant
  useEffect(() => {
    if (stage !== 'code' && (stage !== 'complete' || grantInvalid)) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [stage, grantInvalid])
  const cooldown = remaining(resendUntil, now)
  const grantEstimate = remaining(grantEstimateUntil, now)
  function restart() {
    setCode('')
    setGrant('')
    setPassword('')
    setConfirm('')
    setDisplayName('')
    setError('')
    setStage('email')
  }
  async function sendCode(again = false) {
    if (pending || (again && cooldown > 0)) return
    setPending(true)
    setError('')
    try {
      const normalized = emailSchema.parse(email)
      await apiRequest(
        reset
          ? '/auth/forgot-password'
          : again || resend
            ? '/auth/resend-verification'
            : '/auth/register',
        accepted,
        { method: 'POST', json: { email: normalized } },
      )
      const time = Date.now()
      setEmail(normalized)
      setCode('')
      setGrant('')
      setPassword('')
      setConfirm('')
      setNow(time)
      setResendUntil(time + 60_000)
      setStage('code')
    } catch (e) {
      setError(describeError(e))
    } finally {
      setPending(false)
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || grantInvalid) return
    if (stage === 'email') {
      await sendCode()
      return
    }
    setPending(true)
    setError('')
    try {
      if (stage === 'code') {
        const result = await apiRequest(
          reset ? '/auth/verify-reset-code' : '/auth/verify-email',
          grantSchema,
          {
            method: 'POST',
            json: { email: emailSchema.parse(email), code: otpSchema.parse(code) },
          },
        )
        const time = Date.now()
        setGrant(result.grant)
        setCode('')
        setNow(time)
        setGrantEstimateUntil(time + 10 * 60_000)
        setStage('complete')
      } else if (stage === 'complete') {
        if (password !== confirm) throw new Error('Mật khẩu xác nhận không khớp.')
        const parsed = passwordSchema.parse(password)
        if (reset) {
          await apiRequest('/auth/reset-password', z.undefined(), {
            method: 'POST',
            credentials: 'include',
            json: { token: grant, newPassword: parsed },
          })
          clearLocalSession()
        } else {
          await apiRequest(
            '/auth/complete-registration',
            z.object({ id: z.string(), email: z.string() }),
            {
              method: 'POST',
              json: {
                token: grant,
                displayName: z.string().trim().min(1).max(100).parse(displayName),
                password: parsed,
              },
            },
          )
        }
        setGrant('')
        setPassword('')
        setConfirm('')
        setStage('done')
      }
    } catch (e) {
      if (stage === 'complete' && e instanceof ApiError && e.code === 'INVALID_EMAIL_TOKEN') {
        setGrant('')
        setPassword('')
        setConfirm('')
      }
      setError(describeError(e))
    } finally {
      setPending(false)
    }
  }
  const heading =
    stage === 'email'
      ? reset
        ? 'Quên mật khẩu'
        : resend
          ? 'Gửi lại mã xác thực'
          : 'Đăng ký'
      : stage === 'code'
        ? reset
          ? 'Xác thực mã khôi phục'
          : 'Xác thực email'
        : stage === 'complete'
          ? reset
            ? 'Đặt lại mật khẩu'
            : 'Hoàn tất đăng ký'
          : reset
            ? 'Đặt lại mật khẩu thành công'
            : 'Đăng ký thành công'
  return (
    <form
      className={panel}
      onSubmit={(event) => {
        void submit(event)
      }}
    >
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
          {stage === 'done'
            ? 'Hoàn tất'
            : `Bước ${stage === 'email' ? 1 : stage === 'code' ? 2 : 3}/3`}
        </p>
        <h1 className="text-2xl font-bold text-slate-900">{heading}</h1>
      </header>
      {stage === 'email' && (
        <>
          <p className="text-sm text-slate-600">Nhập email để nhận mã xác thực gồm 6 chữ số.</p>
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
        </>
      )}
      {stage === 'code' && (
        <>
          <p className="text-sm text-slate-600">{generic}</p>
          <p className="break-all text-sm font-semibold">{email}</p>
          <label className="block text-sm font-medium">
            Mã xác thực
            <TextInput
              className="text-center font-mono tracking-[0.35em]"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              disabled={pending}
            />
          </label>
          <p className="text-sm text-slate-500">
            Mã có hiệu lực 5 phút kể từ khi được tạo. Hệ thống kiểm tra hiệu lực khi bạn gửi mã để
            xác thực.
          </p>
        </>
      )}
      {stage === 'complete' && !grantInvalid && (
        <>
          {grantEstimate > 0 ? (
            <Alert tone="success">
              Email đã được xác thực. Thời gian hoàn tất ước tính còn {clock(grantEstimate)}.
            </Alert>
          ) : (
            <Alert>
              Phiên xác thực có thể đã hết hạn. Bạn có thể tiếp tục để hệ thống kiểm tra hoặc bắt
              đầu lại.
            </Alert>
          )}
          {!reset && (
            <label className="block text-sm font-medium">
              Họ và tên
              <TextInput
                required
                maxLength={100}
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={pending}
              />
            </label>
          )}
          <PasswordField
            hint={passwordPolicyHint}
            label="Mật khẩu mới"
            className={field}
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={pending}
          />
          <PasswordField
            label="Xác nhận mật khẩu"
            className={field}
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={pending}
          />
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {stage !== 'done' && !grantInvalid && (
        <Button
          type="submit"
          fullWidth
          busy={pending}
          disabled={pending || (stage === 'code' && code.length !== 6)}
        >
          {pending
            ? 'Đang xử lý…'
            : stage === 'email'
              ? 'Gửi mã xác thực'
              : stage === 'code'
                ? 'Xác thực mã'
                : reset
                  ? 'Đặt lại mật khẩu'
                  : 'Đăng ký'}
        </Button>
      )}
      {stage === 'code' && (
        <div className="flex flex-wrap justify-between gap-3 text-sm">
          <button
            type="button"
            disabled={pending || cooldown > 0}
            onClick={() => {
              void sendCode(true)
            }}
            className="font-semibold text-indigo-600 disabled:text-slate-400"
          >
            {cooldown > 0 ? `Gửi lại mã sau ${cooldown} giây` : 'Gửi lại mã'}
          </button>
          <button type="button" disabled={pending} className="text-slate-600" onClick={restart}>
            Đổi email
          </button>
        </div>
      )}
      {stage === 'complete' && (
        <button
          type="button"
          disabled={pending}
          onClick={restart}
          className="text-sm text-indigo-600"
        >
          Bắt đầu lại
        </button>
      )}
      {stage === 'done' && (
        <Alert tone="success">
          {reset
            ? 'Các phiên cũ đã bị thu hồi. Hãy đăng nhập bằng mật khẩu mới.'
            : 'Tài khoản học viên đã được tạo. Hãy đăng nhập để tiếp tục.'}
        </Alert>
      )}
      <p className="flex flex-wrap gap-4 text-sm text-indigo-600">
        <Link state={returnState} to="/login">
          Đăng nhập
        </Link>
        {stage !== 'done' && (
          <Link state={returnState} to={reset ? '/register' : '/forgot-password'}>
            {reset ? 'Đăng ký' : 'Quên mật khẩu?'}
          </Link>
        )}
      </p>
    </form>
  )
}
export function RequestEmailPage({ reset = false }: { reset?: boolean }) {
  return <OtpFlow key={reset ? 'reset' : 'resend'} reset={reset} resend={!reset} />
}
export function RegistrationOtpPage() {
  return <OtpFlow key="registration" reset={false} resend={false} />
}
export function VerifyEmailPage() {
  return <RegistrationOtpPage />
}
export function ResetPasswordPage() {
  return <OtpFlow key="recovery" reset resend={false} />
}
