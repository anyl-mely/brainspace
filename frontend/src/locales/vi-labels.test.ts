import { describe, expect, it } from 'vitest'
import { apiErrorText, metricLabel, roleLabel, statusLabel } from './vi-labels'
describe('Vietnamese presentation labels', () => {
  it('localizes roles and statuses without changing their enum values', () => {
    expect(roleLabel('STUDENT')).toBe('Học viên')
    expect(roleLabel('INSTRUCTOR')).toBe('Giảng viên')
    expect(statusLabel('LOCKED')).toBe('Đã khóa')
    expect(metricLabel('activeUsers')).toBe('Tài khoản hoạt động')
  })
  it('uses safe localized errors for OTP and unknown backend errors', () => {
    expect(apiErrorText('INVALID_OTP', 400)).toContain('Mã xác thực')
    expect(apiErrorText('internal SQL error', 500)).not.toContain('SQL')
  })
})

describe('Authentication error refinement', () => {
  it('maps the generic credential failure without distinguishing account existence', () => {
    expect(apiErrorText('INVALID_CREDENTIALS', 401)).toBe(
      'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.',
    )
  })
  it('maps a wrong current password separately', () => {
    expect(apiErrorText('INVALID_CURRENT_PASSWORD', 400)).toBe(
      'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.',
    )
  })
  it('does not classify session expiry as a wrong password', () => {
    expect(apiErrorText('UNAUTHENTICATED', 401)).toContain('đăng nhập lại')
    expect(apiErrorText('UNKNOWN_401', 401)).not.toContain('mật khẩu')
  })
  it('keeps network, rate limit and unknown server errors distinct and safe', () => {
    expect(apiErrorText('NETWORK_ERROR', null)).toContain('kết nối')
    expect(apiErrorText('RATE_LIMITED', 429)).toContain('quá nhiều')
    expect(apiErrorText('SQL_PRIVATE_DETAIL', 500)).toBe(
      'Hệ thống đang gặp sự cố. Vui lòng thử lại sau.',
    )
  })
})
