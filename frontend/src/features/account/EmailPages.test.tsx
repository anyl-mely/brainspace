// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountContext, type AccountActions } from '../auth/account.context'
import { RegistrationOtpPage, RequestEmailPage } from './EmailPages'

const email = 'otp-fixture@example.test'
const grant = 'x'.repeat(43)
const password = 'Fixture-password-123!'
const api = 'http://localhost:3000/api/v1/auth/'
const fetchMock = vi.fn<typeof fetch>()
const clearLocalSession = vi.fn()
const actions: AccountActions = {
  login: vi.fn(),
  logout: vi.fn(),
  register: vi.fn(),
  request: vi.fn(),
  clearLocalSession,
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-11T00:00:00Z'))
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
  clearLocalSession.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function showFlow(reset = false) {
  render(
    <MemoryRouter>
      <AccountContext.Provider value={actions}>
        {reset ? <RequestEmailPage reset /> : <RegistrationOtpPage />}
      </AccountContext.Provider>
    </MemoryRouter>,
  )
}

function accepted() {
  return Response.json({ success: true, data: { accepted: true } }, { status: 202 })
}

function failure(status: number, code: string) {
  return Response.json(
    { success: false, error: { code, message: 'Internal fixture details' } },
    { status },
  )
}

function enter(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

async function click(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

function disabled(name: string | RegExp) {
  return (screen.getByRole('button', { name }) as HTMLButtonElement).disabled
}

async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function requestCode() {
  fetchMock.mockResolvedValueOnce(accepted())
  enter('Địa chỉ email', email)
  await click('Gửi mã xác thực')
}

async function verifyCode() {
  fetchMock.mockResolvedValueOnce(
    Response.json({ success: true, data: { grant } }, { status: 200 }),
  )
  enter('Mã xác thực', '123456')
  await click('Xác thực mã')
}

function enterPassword() {
  enter('Mật khẩu mới', password)
  enter('Xác nhận mật khẩu', password)
}

describe('OtpFlow using the account API client', () => {
  it('blocks duplicate submits while pending and describes 202 without claiming delivery', async () => {
    let finish!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)))
    showFlow()
    enter('Địa chỉ email', email)
    await click('Gửi mã xác thực')
    expect(disabled('Đang xử lý…')).toBe(true)
    await click('Đang xử lý…')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => finish(accepted()))
    expect(screen.getByRole('heading', { name: 'Xác thực email' })).toBeTruthy()
    expect(screen.getByText(/Yêu cầu đã được tiếp nhận/).textContent).toContain(
      'Hộp thư đến và Thư rác',
    )
    expect(screen.getByText(/Nếu địa chỉ email đủ điều kiện/)).toBeTruthy()
    expect(screen.queryByText(/đã gửi mã|đã nhận được mã/i)).toBeNull()
  })

  it('waits at least 60 seconds for a resend and uses the registration resend endpoint', async () => {
    showFlow()
    await requestCode()
    expect(disabled('Gửi lại mã sau 60 giây')).toBe(true)
    await elapse(59_000)
    expect(disabled('Gửi lại mã sau 1 giây')).toBe(true)
    await click('Gửi lại mã sau 1 giây')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await elapse(1000)
    expect(disabled('Gửi lại mã')).toBe(false)
    fetchMock.mockResolvedValueOnce(accepted())
    await click('Gửi lại mã')
    expect(fetchMock).toHaveBeenLastCalledWith(
      api + 'resend-verification',
      expect.objectContaining({ body: JSON.stringify({ email }) }),
    )
    expect(disabled('Gửi lại mã sau 60 giây')).toBe(true)
  })

  it('keeps the email form and gives actionable feedback on network failure', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network failed'))
    showFlow()
    enter('Địa chỉ email', email)
    await click('Gửi mã xác thực')
    expect(screen.getByRole('alert').textContent).toContain('kiểm tra kết nối')
    expect(disabled('Gửi mã xác thực')).toBe(false)
    expect(screen.queryByLabelText('Mã xác thực')).toBeNull()
  })

  it('shows safe feedback on a resend 429 and stays in the code step', async () => {
    showFlow(true)
    await requestCode()
    await elapse(60_000)
    fetchMock.mockResolvedValueOnce(failure(429, 'RATE_LIMITED'))
    await click('Gửi lại mã')
    expect(fetchMock).toHaveBeenLastCalledWith(api + 'forgot-password', expect.any(Object))
    expect(screen.getByRole('alert').textContent).toContain('quá nhiều yêu cầu')
    expect(screen.getByLabelText('Mã xác thực')).toBeTruthy()
    expect(screen.queryByText('Internal fixture details')).toBeNull()
  })

  it('submits the code after five client minutes and displays the server rejection', async () => {
    showFlow()
    await requestCode()
    await elapse(5 * 60_000)
    enter('Mã xác thực', '123456')
    expect(disabled('Xác thực mã')).toBe(false)
    fetchMock.mockResolvedValueOnce(failure(400, 'INVALID_OTP'))
    await click('Xác thực mã')
    expect(fetchMock).toHaveBeenLastCalledWith(api + 'verify-email', expect.any(Object))
    expect(screen.getByRole('alert').textContent).toContain('không hợp lệ hoặc đã hết hạn')
    expect(disabled('Gửi lại mã')).toBe(false)
  })

  it('allows changing the email and sends a new request with the edited address', async () => {
    showFlow()
    await requestCode()
    enter('Mã xác thực', '123456')
    await click('Đổi email')
    expect(screen.queryByLabelText('Mã xác thực')).toBeNull()
    const otherEmail = 'other-fixture@example.test'
    enter('Địa chỉ email', otherEmail)
    fetchMock.mockResolvedValueOnce(accepted())
    await click('Gửi mã xác thực')
    expect(fetchMock).toHaveBeenLastCalledWith(
      api + 'register',
      expect.objectContaining({ body: JSON.stringify({ email: otherEmail }) }),
    )
    expect((screen.getByLabelText('Mã xác thực') as HTMLInputElement).value).toBe('')
  })

  it.each([0, 10 * 60_000])(
    'honors a rejected grant after %d client milliseconds and allows restarting recovery',
    async (elapsed) => {
      showFlow(true)
      await requestCode()
      await verifyCode()
      await elapse(elapsed)
      if (elapsed) expect(screen.getByText(/Phiên xác thực có thể đã hết hạn/)).toBeTruthy()
      enterPassword()
      fetchMock.mockResolvedValueOnce(failure(400, 'INVALID_EMAIL_TOKEN'))
      await click('Đặt lại mật khẩu')
      expect(screen.getByRole('alert').textContent).toContain('Vui lòng bắt đầu lại')
      expect(screen.queryByLabelText('Mật khẩu mới')).toBeNull()
      expect(screen.queryByText(/Email đã được xác thực/)).toBeNull()
      expect(clearLocalSession).not.toHaveBeenCalled()
      await click('Bắt đầu lại')
      expect(screen.getByRole('heading', { name: 'Quên mật khẩu' })).toBeTruthy()
      expect(screen.queryByRole('alert')).toBeNull()
      await requestCode()
      expect(screen.getByRole('heading', { name: 'Xác thực mã khôi phục' })).toBeTruthy()
    },
  )

  it('clears the local session after a successful reset with the refresh cookie included', async () => {
    showFlow(true)
    await requestCode()
    await verifyCode()
    enterPassword()
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await click('Đặt lại mật khẩu')
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      api + 'forgot-password',
      api + 'verify-reset-code',
      api + 'reset-password',
    ])
    expect(fetchMock).toHaveBeenLastCalledWith(
      api + 'reset-password',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ token: grant, newPassword: password }),
      }),
    )
    expect(clearLocalSession).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('heading', { name: 'Đặt lại mật khẩu thành công' })).toBeTruthy()
  })
})
