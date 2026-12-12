// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  getWorkspaceModel,
  getActiveNavigationItem,
} from '../../components/layout/workspace-navigation'
import {
  adminUserSchema,
  auditEventSchema,
  buildAdminQuery,
  canManageUser,
  dateWindow,
} from './admin-data'

const user = {
  id: 'user-1',
  displayName: 'Test Student',
  email: 'test@example.test',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: null,
  createdAt: '2026-12-08T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
} as const

describe('Administration presentation policy', () => {
  it('adds audit navigation only to the admin workspace', () => {
    expect(
      getWorkspaceModel('ADMIN', '/admin/audit-logs')
        .sections.flatMap((section) => section.items)
        .some((item) => item.path === '/admin/audit-logs'),
    ).toBe(true)
    for (const role of ['STUDENT', 'INSTRUCTOR'] as const)
      expect(
        getWorkspaceModel(role, '/admin/audit-logs')
          .sections.flatMap((section) => section.items)
          .some((item) => item.path === '/admin/audit-logs'),
      ).toBe(false)
  })
  it('marks the audit route as the only active destination', () => {
    const model = getWorkspaceModel('ADMIN', '/admin/audit-logs')
    expect(getActiveNavigationItem(model.sections, '/admin/audit-logs')?.path).toBe(
      '/admin/audit-logs',
    )
  })
  it('does not expose self-management controls', () => {
    expect(canManageUser('user-1', user)).toBe(false)
    expect(canManageUser(undefined, user)).toBe(false)
    expect(canManageUser('admin-1', user)).toBe(true)
  })
  it('omits empty filters and keeps server pagination and sort', () => {
    const query = new URLSearchParams(
      buildAdminQuery(2, { search: 'Nguyễn An', role: '', sort: 'email:asc' }),
    )
    expect(query.get('page')).toBe('2')
    expect(query.get('limit')).toBe('20')
    expect(query.get('search')).toBe('Nguyễn An')
    expect(query.has('role')).toBe(false)
    expect(query.get('sort')).toBe('email:asc')
  })
  it('uses an exclusive next-day boundary in the browser timezone', () => {
    expect(dateWindow('2026-12-08', '2026-12-08')).toEqual({
      from: new Date(2026, 11, 8).toISOString(),
      to: new Date(2026, 11, 9).toISOString(),
    })
    expect(dateWindow('', '')).toEqual({})
  })
  it('parses the minimal admin DTO without private profile fields', () => {
    expect(adminUserSchema.parse({ ...user, passwordHash: 'not allowed' })).not.toHaveProperty(
      'passwordHash',
    )
  })
  it('rejects an incomplete audit event', () => {
    expect(auditEventSchema.safeParse({ id: 'x', action: 'ROLE_CHANGED' }).success).toBe(false)
  })
})

describe('Confirmation dialog', () => {
  const prototype = HTMLDialogElement.prototype
  const showDescriptor = Object.getOwnPropertyDescriptor(prototype, 'showModal')
  const closeDescriptor = Object.getOwnPropertyDescriptor(prototype, 'close')
  beforeEach(() => {
    // jsdom does not provide the browser's modal focus/top-layer behavior.
    Object.defineProperty(prototype, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute('open', '')
      },
    })
    Object.defineProperty(prototype, 'close', {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute('open')
      },
    })
  })
  afterEach(() => {
    cleanup()
    if (showDescriptor) Object.defineProperty(prototype, 'showModal', showDescriptor)
    else Reflect.deleteProperty(prototype, 'showModal')
    if (closeDescriptor) Object.defineProperty(prototype, 'close', closeDescriptor)
    else Reflect.deleteProperty(prototype, 'close')
  })
  it('focuses cancel and calls only the selected action', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmationDialog title="Xác nhận" onCancel={onCancel} onConfirm={onConfirm}>
        Thay đổi tài khoản
      </ConfirmationDialog>,
    )
    expect(screen.getByRole('dialog')).toBeTruthy()
    const cancel = screen.getByRole('button', { name: 'Hủy' })
    expect(document.activeElement).toBe(cancel)
    fireEvent.click(cancel)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
  it('disables both actions while the mutation is pending', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmationDialog title="Xác nhận" busy onCancel={onCancel} onConfirm={onConfirm}>
        Thay đổi tài khoản
      </ConfirmationDialog>,
    )
    expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true)
    expect(
      (screen.getByRole('button', { name: 'Đang xử lý…' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: false, cancelable: true }))
    expect(onCancel).not.toHaveBeenCalled()
  })
  it('shows errors and prevents repeating a stale confirmation', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmationDialog
        title="Xác nhận"
        error="Dữ liệu đã thay đổi"
        onCancel={onCancel}
        onConfirm={onConfirm}
      >
        Thay đổi tài khoản
      </ConfirmationDialog>,
    )
    expect(screen.getByRole('alert').textContent).toBe('Dữ liệu đã thay đổi')
    expect((screen.getByRole('button', { name: 'Xác nhận' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(false)
  })
  it.each([
    ['primary', 'bg-indigo-600'],
    ['warning', 'bg-amber-100'],
    ['destructive', 'bg-red-700'],
  ] as const)(
    'sets the confirmation tone for %s and keeps Escape available while checking data',
    (tone, color) => {
      const onCancel = vi.fn()
      const onConfirm = vi.fn()
      render(
        <ConfirmationDialog
          title="Xác nhận"
          tone={tone}
          confirmDisabled
          onCancel={onCancel}
          onConfirm={onConfirm}
        >
          Thao tác thử
        </ConfirmationDialog>,
      )
      const modal = screen.getByRole('dialog', { name: 'Xác nhận' })
      expect(modal.getAttribute('aria-describedby')).toBeTruthy()
      const confirm = screen.getByRole('button', { name: 'Xác nhận' })
      expect(confirm.classList.contains(color)).toBe(true)
      fireEvent.click(confirm)
      expect(onConfirm).not.toHaveBeenCalled()
      fireEvent(modal, new Event('cancel', { cancelable: true }))
      expect(onCancel).toHaveBeenCalledTimes(1)
    },
  )

  it('keeps the legacy danger prop and moves focus to a fallback when the opener disappears', () => {
    const focus = { current: null as HTMLHeadingElement | null }
    const noop = () => {}
    function tree(open: boolean) {
      return (
        <>
          <h2
            ref={(node) => {
              focus.current = node
            }}
            tabIndex={-1}
          >
            Danh sách
          </h2>
          {open ? (
            <ConfirmationDialog
              title="Xác nhận"
              danger
              fallbackFocus={focus}
              onCancel={noop}
              onConfirm={noop}
            >
              Thao tác thử
            </ConfirmationDialog>
          ) : (
            <button>Mở</button>
          )}
        </>
      )
    }
    const { rerender } = render(tree(false))
    screen.getByRole('button', { name: 'Mở' }).focus()
    rerender(tree(true))
    expect(screen.getByRole('button', { name: 'Xác nhận' }).classList.contains('bg-red-700')).toBe(
      true,
    )
    rerender(tree(false))
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Danh sách' }))
  })
})
