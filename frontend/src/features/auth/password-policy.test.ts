import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { describeError, loginSchema, passwordSchema } from './account.api'
import { passwordMessages, passwordValidationMessage } from './password-policy'
import { ApiError } from '../../lib/api/api-error'

describe('Password validation UX and bcrypt byte limits', () => {
  it.each([
    ['', passwordMessages.empty],
    ['a'.repeat(7), passwordMessages.short],
    ['a'.repeat(8), undefined],
    ['a'.repeat(50), undefined],
    ['a'.repeat(72), undefined],
    ['a'.repeat(73), passwordMessages.long],
    ['é'.repeat(4), undefined],
    ['é'.repeat(36), undefined],
    ['é'.repeat(37), passwordMessages.long],
    ['🔒'.repeat(18), undefined],
    ['🔒'.repeat(19), passwordMessages.long],
  ] as const)('checks UTF-8 size and schema result for sample %#', (value, expected) => {
    expect(passwordValidationMessage(value)).toBe(expected)
    const result = passwordSchema.safeParse(value)
    if (expected === undefined) {
      expect(result.success).toBe(true)
      if (result.success) expect(result.data).toBe(value)
    } else {
      expect(result.success).toBe(false)
      if (!result.success) expect(describeError(result.error)).toBe(expected)
    }
  })
  it('preserves whitespace and does not truncate or normalize passwords', () => {
    const password = '  café  🔒  '
    expect(passwordSchema.parse(password)).toBe(password)
  })
  it('uses the same password policy inside login validation', () => {
    const result = loginSchema.safeParse({ email: 'user@example.test', password: 'short' })
    expect(result.success).toBe(false)
    if (!result.success) expect(describeError(result.error)).toBe(passwordMessages.short)
  })
  it('does not expose arbitrary Zod issue text', () => {
    const result = z
      .string()
      .refine(() => false, 'private debugging detail')
      .safeParse('example')
    expect(result.success).toBe(false)
    if (!result.success)
      expect(describeError(result.error)).toBe('Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.')
  })
  it('keeps wrong credentials separate from validation and network failures', () => {
    expect(
      describeError(new ApiError('not displayed', { code: 'INVALID_CREDENTIALS', status: 401 })),
    ).toBe('Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.')
    expect(describeError(new ApiError('not displayed', { code: 'NETWORK_ERROR' }))).not.toBe(
      passwordMessages.short,
    )
  })
})
