// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AdminUserActions } from './AdminUserActions'
import type { AdminUser } from './admin-data'

const user: AdminUser = {
  id: 'student-1',
  displayName: 'Nguyễn An',
  email: 'an@example.test',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: null,
  createdAt: '2026-12-08T00:00:00.000Z',
  updatedAt: '2026-12-08T00:00:00.000Z',
}
const open = () => fireEvent.click(screen.getByRole('button', { name: /^Thao tác:/ }))
const select = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))
afterEach(cleanup)

describe('Admin user action disclosure', () => {
  it('requests details and promotion or lock via existing callbacks', () => {
    const onDetails = vi.fn()
    const onChange = vi.fn()
    render(
      <AdminUserActions
        user={user}
        currentUserId="admin-1"
        onDetails={onDetails}
        onChange={onChange}
      />,
    )
    open()
    select('Xem chi tiết')
    expect(onDetails).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
    open()
    select('Cấp quyền giảng viên')
    expect(onChange).toHaveBeenLastCalledWith({ role: 'INSTRUCTOR' })
    open()
    select('Khóa tài khoản')
    expect(onChange).toHaveBeenLastCalledWith({ status: 'LOCKED' })
  })
  it('offers demotion and unlock for a locked instructor', () => {
    const onChange = vi.fn()
    render(
      <AdminUserActions
        user={{ ...user, role: 'INSTRUCTOR', status: 'LOCKED' }}
        currentUserId="admin-1"
        onDetails={vi.fn()}
        onChange={onChange}
      />,
    )
    open()
    select('Chuyển về học viên')
    expect(onChange).toHaveBeenLastCalledWith({ role: 'STUDENT' })
    open()
    select('Mở khóa tài khoản')
    expect(onChange).toHaveBeenLastCalledWith({ status: 'ACTIVE' })
  })
  it('keeps own account read-only without a dropdown', () => {
    const onChange = vi.fn()
    const onDetails = vi.fn()
    render(
      <AdminUserActions
        user={{ ...user, role: 'ADMIN' }}
        currentUserId={user.id}
        onDetails={onDetails}
        onChange={onChange}
      />,
    )
    expect(screen.queryByRole('button', { name: /^Thao tác:/ })).toBeNull()
    expect(screen.getByText('—')).toBeTruthy()
    expect(screen.getByText('Không có thao tác quản trị cho tài khoản của bạn.')).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    expect(onDetails).not.toHaveBeenCalled()
  })
})
