// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api/api-error'
import { AccountContext, type AccountActions } from '../auth/account.context'
import { AuthContext } from '../auth/auth.context'
import {
  AdminAuditPage,
  AdminDashboardPage,
  AdminUsersPage,
  CourseAuditRedirect,
} from './AdminPages'

const id = (suffix: string) => '10000000-0000-4000-8000-00000000000' + suffix
const date = '2026-12-07T00:00:00.000Z'
const user = {
  id: id('1'),
  displayName: 'An',
  email: 'an@example.test',
  role: 'STUDENT',
  status: 'ACTIVE',
  emailVerifiedAt: null,
  createdAt: date,
  updatedAt: date,
} as const
const admin = {
  ...user,
  id: id('2'),
  displayName: 'Admin',
  email: 'admin@example.test',
  role: 'ADMIN',
} as const
const courseId = id('3')
const otherCourseId = id('4')
const pagination = { page: 1, limit: 20, total: 2 }
const accountMetrics = {
  users: 1,
  activeUsers: 1,
  instructors: 0,
  courses: 0,
  documents: 0,
  aiRequests: 0,
  aiTokens: 0,
}
const courseMetrics = { total: 0, pending: 0, published: 0, draft: 0, rejected: 0, archived: 0 }
const courseEvent = {
  id: id('5'),
  actorId: admin.id,
  actorRole: 'ADMIN',
  actorDisplayName: 'Admin',
  courseId,
  courseTitle: 'Khóa học thử',
  beforeStatus: 'PUBLISHED',
  afterStatus: 'ARCHIVED',
  createdAt: date,
  reason: 'Lý do thử nghiệm',
}
const accountEvent = {
  id: id('6'),
  createdAt: date,
  actorId: admin.id,
  targetId: user.id,
  actorDisplayName: 'Admin',
  targetDisplayName: 'An',
  action: 'STATUS_CHANGED',
  beforeRole: 'STUDENT',
  afterRole: 'STUDENT',
  beforeStatus: 'ACTIVE',
  afterStatus: 'LOCKED',
}

function setup(path: string, element: ReactNode, handler: (path: string) => unknown) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const request = vi.fn(handler)
  const account: AccountActions = {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    clearLocalSession: vi.fn(),
    request: async (url, schema) => schema.parse(await request(url)),
  }
  function Location() {
    const location = useLocation()
    return <output aria-label="Địa chỉ trang">{location.pathname + location.search}</output>
  }
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{ status: 'authenticated', user: { id: admin.id, role: 'ADMIN' } }}
      >
        <AccountContext.Provider value={account}>
          <MemoryRouter initialEntries={[path]}>
            {element}
            <Location />
          </MemoryRouter>
        </AccountContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { client, request }
}

function auditHandler(path: string) {
  const url = new URL(path, 'https://example.test')
  if (url.pathname === '/admin/course-audit-logs') {
    return {
      items: [{ ...courseEvent, courseId: url.searchParams.get('courseId') || courseId }],
      pagination: { page: Number(url.searchParams.get('page')), limit: 20, total: 58 },
    }
  }
  return { items: [accountEvent], pagination }
}

afterEach(cleanup)

describe('Independent Admin Dashboard analytics', () => {
  it.each([
    ['/admin/analytics', 'Thống kê chung', 'Trạng thái khóa học', 'Đã lưu trữ'],
    [
      '/admin/course-analytics',
      'Trạng thái khóa học',
      'Thống kê chung',
      'Tài liệu (không gồm đang xóa)',
    ],
  ])(
    'keeps the successful source visible and retries only the failed source %s',
    async (failed, failedRegion, healthyRegion, healthyMetric) => {
      let fail = true
      const { request } = setup('/admin', <AdminDashboardPage />, (path) => {
        if (path === failed && fail)
          throw new ApiError('Lỗi giả lập', { code: 'UNAVAILABLE', status: 503 })
        return path === '/admin/analytics' ? accountMetrics : courseMetrics
      })
      const healthy = within(screen.getByRole('region', { name: healthyRegion }))
      expect(await healthy.findByText(healthyMetric)).toBeTruthy()
      expect(healthy.getAllByText('0').length).toBeGreaterThan(0)
      const offline = within(screen.getByRole('region', { name: failedRegion }))
      expect(await offline.findByRole('alert')).toBeTruthy()
      expect(healthy.queryByRole('alert')).toBeNull()
      fail = false
      fireEvent.click(offline.getByRole('button', { name: 'Thử lại' }))
      await waitFor(() => expect(offline.queryByRole('alert')).toBeNull())
      expect(request.mock.calls.filter(([path]) => path === failed)).toHaveLength(2)
      expect(request.mock.calls.filter(([path]) => path !== failed)).toHaveLength(1)
      expect(screen.getByRole('link', { name: 'Kiểm duyệt khóa học' }).getAttribute('href')).toBe(
        '/admin/courses',
      )
    },
  )
})

describe('Admin user management', () => {
  it('returns focus to the opening row or the result heading when the row disappears', async () => {
    const { client } = setup('/admin/users', <AdminUsersPage />, () => ({
      items: [admin, user],
      pagination,
    }))
    const opener = await screen.findByRole('button', { name: /^Thao tác: An/ })
    const openDetail = () => {
      fireEvent.click(opener)
      fireEvent.click(screen.getByRole('menuitem', { name: 'Xem chi tiết' }))
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Chi tiết tài khoản' }),
      )
    }
    openDetail()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết' }))
    expect(document.activeElement).toBe(opener)
    openDetail()
    const userQuery = client
      .getQueryCache()
      .find({ queryKey: ['account', admin.id, 'admin-users'], exact: false })
    if (!userQuery) throw new Error('Expected the user list query')
    client.setQueryData(userQuery.queryKey, {
      items: [admin],
      pagination: { ...pagination, total: 1 },
    })
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Chi tiết tài khoản' })).toBeNull()
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { name: 'Danh sách tài khoản' }),
      )
    })
  })

  it('distinguishes typed search from applied search when immediate filters change', async () => {
    const { request } = setup('/admin/users', <AdminUsersPage />, () => ({
      items: [],
      pagination: { ...pagination, total: 0 },
    }))
    await screen.findByText('Không tìm thấy tài khoản phù hợp.')
    const search = screen.getByRole('textbox', { name: 'Tìm kiếm' })
    fireEvent.change(search, { target: { value: 'An' } })
    fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'STUDENT' } })
    await waitFor(() => expect(request.mock.lastCall?.[0]).toContain('role=STUDENT'))
    expect(request.mock.lastCall?.[0]).not.toContain('search=')
    expect(screen.getByText('Tất cả tài khoản')).toBeTruthy()
    fireEvent.submit(search.closest('form')!)
    await waitFor(() => expect(request.mock.lastCall?.[0]).toContain('search=An'))
    expect(screen.getByText('An')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }))
    expect(search).toHaveProperty('value', '')
  })
})

describe('Admin audit logs', () => {
  it('uses one tab stop with manual activation and preserves Account filters when switching scope', async () => {
    const controls = userEvent.setup()
    setup('/admin/audit-logs?targetId=' + user.id, <AdminAuditPage />, auditHandler)
    const accounts = screen.getByRole('tab', { name: 'Tài khoản' })
    const courses = screen.getByRole('tab', { name: 'Khóa học' })
    expect(accounts.tabIndex).toBe(0)
    expect(courses.tabIndex).toBe(-1)
    expect(screen.getByRole('tabpanel', { name: 'Tài khoản' }).id).toBe(
      accounts.getAttribute('aria-controls'),
    )
    accounts.focus()
    await controls.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(courses)
    expect(accounts.getAttribute('aria-selected')).toBe('true')
    await controls.keyboard('{Home}')
    expect(document.activeElement).toBe(accounts)
    await controls.keyboard('{End}{Enter}')
    expect(courses.getAttribute('aria-selected')).toBe('true')
    await controls.tab()
    expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'Khóa học' }))
    await controls.click(accounts)
    expect(screen.getByLabelText('ID tài khoản đích')).toHaveProperty('value', user.id)
  })

  it('associates invalid filters with fields and sends the local day with an exclusive upper bound', async () => {
    const { request } = setup('/admin/audit-logs', <AdminAuditPage />, auditHandler)
    await screen.findByRole('table', { name: 'Nhật ký thay đổi tài khoản' })
    const formButton = screen.getByRole('button', { name: 'Áp dụng bộ lọc' })
    const actor = screen.getByLabelText('ID người thực hiện')
    fireEvent.change(actor, { target: { value: 'bad-id' } })
    fireEvent.click(formButton)
    expect(actor.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('ID người thực hiện không hợp lệ.').id).toBe(
      actor.getAttribute('aria-describedby'),
    )
    expect(document.activeElement).toBe(actor)
    expect(request).toHaveBeenCalledTimes(1)

    fireEvent.change(actor, { target: { value: admin.id } })
    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-08' } })
    const through = screen.getByLabelText('Đến hết ngày')
    fireEvent.change(through, { target: { value: '2026-12-07' } })
    fireEvent.click(formButton)
    expect(through.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(through)
    fireEvent.change(through, { target: { value: '2026-12-08' } })
    fireEvent.click(formButton)
    await waitFor(() => expect(request.mock.lastCall?.[0]).toContain('actorId=' + admin.id))
    const sent = new URL(request.mock.lastCall![0], 'https://example.test').searchParams
    expect(sent.get('from')).toBe(new Date(2026, 11, 8).toISOString())
    expect(sent.get('to')).toBe(new Date(2026, 11, 9).toISOString())
  })

  it('preserves the legacy Course Audit deep link and applies courseId with server pagination', async () => {
    const { request } = setup(
      '/admin/course-audit-logs?courseId=' + courseId + '&page=2',
      <Routes>
        <Route path="/admin/course-audit-logs" element={<CourseAuditRedirect />} />
        <Route path="/admin/audit-logs" element={<AdminAuditPage />} />
      </Routes>,
      auditHandler,
    )
    const table = within(await screen.findByRole('table', { name: 'Nhật ký khóa học' }))
    expect(table.getByText(/Quản trị viên/)).toBeTruthy()
    expect(table.getByText('Đã lưu trữ')).toBeTruthy()
    expect(table.getByText('Lý do thử nghiệm')).toBeTruthy()
    expect(screen.getByLabelText('Địa chỉ trang').textContent).toContain(
      '/admin/audit-logs?courseId=',
    )
    expect(request.mock.lastCall?.[0]).toContain('page=2')
    expect(request.mock.lastCall?.[0]).toContain('courseId=' + courseId)
    const course = screen.getByLabelText('ID khóa học')
    const apply = screen.getByRole('button', { name: 'Áp dụng bộ lọc' })
    fireEvent.change(course, { target: { value: 'invalid' } })
    fireEvent.click(apply)
    expect(screen.getByRole('alert').textContent).toBe('ID khóa học không hợp lệ.')
    expect(document.activeElement).toBe(course)
    expect(request).toHaveBeenCalledTimes(1)
    fireEvent.change(course, { target: { value: otherCourseId } })
    fireEvent.click(apply)
    await waitFor(() =>
      expect(request.mock.lastCall?.[0]).toBe(
        '/admin/course-audit-logs?page=1&limit=20&courseId=' + otherCourseId,
      ),
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Sau' }))
    await waitFor(() =>
      expect(request.mock.lastCall?.[0]).toBe(
        '/admin/course-audit-logs?page=2&limit=20&courseId=' + otherCourseId,
      ),
    )
  })
})
