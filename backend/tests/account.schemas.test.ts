import { describe, expect, it } from 'vitest'
import {
  adminPatchSchema,
  listUsersSchema,
  passwordSchema,
  profileSchema,
  registerSchema,
  completeRegistrationSchema,
} from '../src/modules/account/account.schemas.js'

describe('Account input validation', () => {
  it('normalizes the registration email and completion display name', () => {
    expect(registerSchema.parse({ email: ' USER@EXAMPLE.TEST ' })).toEqual({
      email: 'user@example.test',
    })
    expect(
      completeRegistrationSchema.parse({
        token: 'a'.repeat(43),
        displayName: ' User ',
        password: 'password1',
      }).displayName,
    ).toBe('User')
  })
  it('rejects registration role injection and premature credentials', () => {
    expect(
      registerSchema.safeParse({ email: 'user@example.test', password: 'password1' }).success,
    ).toBe(false)
    expect(
      completeRegistrationSchema.safeParse({
        token: 'a'.repeat(43),
        displayName: 'User',
        password: 'password1',
        role: 'ADMIN',
      }).success,
    ).toBe(false)
  })
  it('validates bcrypt limits in bytes rather than code units', () => {
    expect(passwordSchema.safeParse('a'.repeat(7)).success).toBe(false)
    expect(passwordSchema.safeParse('a'.repeat(72)).success).toBe(true)
    expect(passwordSchema.safeParse('a'.repeat(73)).success).toBe(false)
    expect(passwordSchema.safeParse('\u00e9'.repeat(37)).success).toBe(false)
  })
  it('restricts profile fields and makes avatarUrl server-owned', () => {
    expect(profileSchema.safeParse({ role: 'ADMIN' }).success).toBe(false)
    expect(profileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false)
    expect(profileSchema.safeParse({ preferences: { language: 'en' } }).success).toBe(true)
    expect(profileSchema.safeParse({ avatarUrl: null }).success).toBe(false)
    expect(profileSchema.safeParse({ avatarUrl: 'https://example.test/avatar.png' }).success).toBe(
      false,
    )
  })
  it('validates pagination and sort allowlist', () => {
    expect(listUsersSchema.parse({ page: '2', limit: '20' })).toMatchObject({ page: 2, limit: 20 })
    expect(listUsersSchema.safeParse({ limit: '101' }).success).toBe(false)
    expect(listUsersSchema.safeParse({ sort: 'passwordHash:asc' }).success).toBe(false)
  })
  it('prevents granting admin or arbitrary fields through admin patch', () => {
    expect(adminPatchSchema.safeParse({ role: 'ADMIN' }).success).toBe(false)
    expect(adminPatchSchema.safeParse({ role: 'INSTRUCTOR' }).success).toBe(true)
    expect(adminPatchSchema.safeParse({ passwordHash: 'bad' }).success).toBe(false)
  })
})

describe('Password byte policy regression (v4.6.2)', () => {
  it.each([
    ['', false],
    ['a'.repeat(7), false],
    ['a'.repeat(8), true],
    ['a'.repeat(50), true],
    ['a'.repeat(72), true],
    ['a'.repeat(73), false],
    ['é'.repeat(4), true],
    ['é'.repeat(36), true],
    ['é'.repeat(37), false],
    ['🔒'.repeat(18), true],
    ['🔒'.repeat(19), false],
  ] as const)('preserves bcrypt byte limits for sample %#', (value, allowed) => {
    const result = passwordSchema.safeParse(value)
    expect(result.success).toBe(allowed)
    if (result.success) expect(result.data).toBe(value)
  })
})
