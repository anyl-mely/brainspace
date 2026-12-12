// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { AdminUsersTable } from './AdminUsersTable'
import type { AdminUser } from './admin-data'

const student: AdminUser = {
  id: 'student-1',
  displayName: 'Học viên mẫu',
  email: 'student@example.test',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: null,
  createdAt: new Date(2026, 11, 8, 9, 23).toISOString(),
  updatedAt: '2026-12-08T00:00:00.000Z',
}
const admin: AdminUser = {
  ...student,
  id: 'admin-1',
  displayName: 'Admin mẫu',
  email: 'admin@example.test',
  role: 'ADMIN',
}
const setup = () => {
  const onDetails = vi.fn()
  const onChange = vi.fn()
  render(
    <AdminUsersTable
      users={[student, admin]}
      currentUserId={admin.id}
      busy={false}
      onDetails={onDetails}
      onChange={onChange}
    />,
  )
  return { onDetails, onChange }
}
afterEach(cleanup)
describe('User table alignment and own-account presentation', () => {
  it('centers headings and data consistently except the account column', () => {
    setup()
    const rows = screen.getAllByRole('row')
    const headers = within(rows[0]!).getAllByRole('columnheader')
    expect(headers).toHaveLength(5)
    for (const [index, header] of headers.entries()) {
      expect(header.classList.contains(index === 0 ? 'text-left' : 'text-center')).toBe(true)
      expect(header.classList.contains('align-middle')).toBe(true)
    }
    for (const row of rows.slice(1)) {
      const cells = within(row).getAllByRole('cell')
      expect(cells).toHaveLength(5)
      for (const [index, cell] of cells.entries()) {
        expect(cell.classList.contains(index === 0 ? 'text-left' : 'text-center')).toBe(true)
        expect(cell.classList.contains('align-middle')).toBe(true)
      }
    }
  })
  it('keeps the own admin row, badge and accessible no-action placeholder', () => {
    setup()
    const row = screen.getByText('admin@example.test').closest('tr')!
    expect(within(row).getByText('Bạn')).toBeTruthy()
    expect(within(row).queryByRole('button')).toBeNull()
    expect(within(row).getByText('—')).toBeTruthy()
    expect(within(row).getByText('Không có thao tác quản trị cho tài khoản của bạn.')).toBeTruthy()
    expect(within(row).queryByText('Không thể tự đổi quyền hoặc trạng thái.')).toBeNull()
  })
  it('contains positioned helper text inside the keyboard-reachable scroller', () => {
    setup()
    const scroller = screen.getByRole('region', { name: 'Bảng tài khoản' })
    expect(scroller.classList.contains('relative')).toBe(true)
    expect(scroller.classList.contains('overflow-x-auto')).toBe(true)
    expect(scroller.tabIndex).toBe(0)
    expect(
      scroller.contains(screen.getByText('Không có thao tác quản trị cho tài khoản của bạn.')),
    ).toBe(true)
  })
  it('renders the creation date and time on separate lines in the browser timezone', () => {
    setup()
    const row = screen.getByText('student@example.test').closest('tr')!
    expect(within(row).getByText('08/12/2026')).toBeTruthy()
    expect(within(row).getByText('09:23')).toBeTruthy()
    expect(row.querySelector('time')?.getAttribute('datetime')).toBe(student.createdAt)
  })
  it('preserves actions and routes changes to the existing callbacks', () => {
    const { onDetails, onChange } = setup()
    const row = screen.getByText('student@example.test').closest('tr')!
    fireEvent.click(within(row).getByRole('button', { name: /^Thao tác:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Xem chi tiết' }))
    expect(onDetails).toHaveBeenCalledWith(student.id)
    fireEvent.click(within(row).getByRole('button', { name: /^Thao tác:/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Khóa tài khoản' }))
    expect(onChange).toHaveBeenCalledWith(student, { status: 'LOCKED' })
  })
})
