import { describe, expect, it } from 'vitest'
import { classifyAdminChange } from '../src/modules/account/admin-audit.js'
import { adminPatchSchema, listAuditSchema } from '../src/modules/account/account.schemas.js'

const active = { role: 'STUDENT', status: 'ACTIVE' } as const

describe('Admin audit transitions', () => {
  it('does not classify a no-op as a change', () => {
    expect(classifyAdminChange(active, active)).toBeNull()
  })
  it('classifies a role change', () => {
    expect(classifyAdminChange(active, { ...active, role: 'INSTRUCTOR' })).toBe('ROLE_CHANGED')
  })
  it('classifies a status change', () => {
    expect(classifyAdminChange(active, { ...active, status: 'LOCKED' })).toBe('STATUS_CHANGED')
  })
  it('classifies a combined change', () => {
    expect(classifyAdminChange(active, { role: 'INSTRUCTOR', status: 'LOCKED' })).toBe(
      'ROLE_AND_STATUS_CHANGED',
    )
  })
  it('defaults to bounded pagination', () => {
    expect(listAuditSchema.parse({})).toEqual({ page: 1, limit: 20 })
  })
  it('rejects invalid filters and excessive page size', () => {
    for (const input of [
      { action: 'OTHER' },
      { actorId: 'x' },
      { targetId: 'x' },
      { limit: '101' },
      { password: 'x' },
    ])
      expect(listAuditSchema.safeParse(input).success).toBe(false)
  })
  it('rejects reversed and empty time windows', () => {
    const from = '2026-12-08T00:00:00.000Z'
    expect(listAuditSchema.safeParse({ from, to: from }).success).toBe(false)
    expect(listAuditSchema.safeParse({ from, to: '2026-12-07T00:00:00.000Z' }).success).toBe(false)
    expect(listAuditSchema.safeParse({ from, to: '2026-12-09T00:00:00.000Z' }).success).toBe(true)
  })
  it('supports optional optimistic precondition but rejects precondition-only patch and ADMIN grant', () => {
    const expectedUpdatedAt = '2026-12-08T00:00:00.000Z'
    expect(adminPatchSchema.safeParse({ expectedUpdatedAt }).success).toBe(false)
    expect(adminPatchSchema.safeParse({ role: 'ADMIN', expectedUpdatedAt }).success).toBe(false)
    expect(adminPatchSchema.safeParse({ role: 'INSTRUCTOR', expectedUpdatedAt }).success).toBe(true)
    expect(adminPatchSchema.safeParse({ status: 'LOCKED', expectedUpdatedAt: 'bad' }).success).toBe(
      false,
    )
  })
})
