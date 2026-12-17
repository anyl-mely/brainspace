// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { AuthContext } from '../../features/auth/auth.context'
import type { UserRole } from '../../features/auth/auth.types'
import {
  AdminLayout,
  InstructorLayout,
  LearnerLayout,
  ProfileLayout,
} from '../../layouts/WorkspaceLayouts'
import PublicLayout from '../../layouts/PublicLayout'
import { AccountMenu } from './LayoutChrome'
import {
  getActiveNavigationItem,
  getWorkspaceModel,
  navigationAriaCurrent,
  resolveWorkspace,
} from './workspace-navigation'

// These composition tests isolate existing logout and DEV health requests.
// The real auth/provider/router regression suites and manual tests still run separately.
vi.mock('../../features/account/AccountPages', () => ({
  LogoutButton: () => <button type="button">Đăng xuất</button>,
}))
vi.mock('../common/ApiHealthStatus', () => ({ default: () => null }))
vi.mock('../../features/account/AccountIdentity', () => ({ AccountIdentity: () => null }))
afterEach(cleanup)

const destinations = (role: UserRole, pathname: string, search = '') =>
  getWorkspaceModel(role, pathname, search).sections.flatMap((section) =>
    section.items.map((item) => item.path),
  )
function LocationProbe() {
  const { pathname, search } = useLocation()
  return <p data-testid="current-url">{pathname + search}</p>
}
function renderWorkspace(path: string, role: UserRole | null) {
  return render(
    <AuthContext.Provider
      value={
        role === null
          ? { status: 'unauthenticated', user: null }
          : { status: 'authenticated', user: { id: 'navigation-test-user', role } }
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app" element={<LearnerLayout />}>
            <Route index element={<LocationProbe />} />
            <Route path="paths/*" element={<LocationProbe />} />
          </Route>
          <Route path="/instructor" element={<InstructorLayout />}>
            <Route path="courses/*" element={<LocationProbe />} />
          </Route>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<LocationProbe />} />
            <Route path="users" element={<LocationProbe />} />
          </Route>
          <Route path="/profile" element={<ProfileLayout />}>
            <Route index element={<LocationProbe />} />
          </Route>
          <Route element={<PublicLayout />}>
            <Route path="/courses/*" element={<LocationProbe />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}
function openNavigation(title: string) {
  const label = `Điều hướng ${title}`
  const toggle = screen.getByRole('button', { name: label })
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle)
  return within(screen.getByRole('navigation', { name: label }))
}

describe('Workspace navigation policy', () => {
  it('organizes the student journey without losing any existing destination', () => {
    expect(destinations('STUDENT', '/app')).toEqual([
      '/app',
      '/courses',
      '/app/enrollments',
      '/app/paths',
      '/app/library',
      '/app/notes',
      '/app/tutor',
      '/app/quizzes',
      '/app/flashcards',
      '/app/analytics',
      '/app/instructor-application',
      '/profile',
    ])
  })
  it('keeps admin navigation isolated from learning and teaching', () => {
    expect(destinations('ADMIN', '/profile', '?workspace=learning')).toEqual([
      '/admin',
      '/admin/users',
      '/admin/instructor-applications',
      '/admin/courses',
      '/admin/audit-logs',
      '/profile',
    ])
  })
  it('allows only instructors to switch between both workspaces', () => {
    expect(destinations('INSTRUCTOR', '/app')).toContain('/instructor/courses')
    expect(destinations('INSTRUCTOR', '/instructor/courses')).toContain('/app')
    expect(destinations('STUDENT', '/app')).not.toContain('/instructor/courses')
  })
  it('preserves the instructor learner context through profile reload', () => {
    const learner = getWorkspaceModel('INSTRUCTOR', '/app/paths')
    expect(learner.profileTo).toBe('/profile?workspace=learning')
    expect(resolveWorkspace('INSTRUCTOR', '/profile', '?workspace=learning')).toBe('learner')
    expect(resolveWorkspace('INSTRUCTOR', '/profile')).toBe('instructor')
  })
  it('ignores untrusted, ambiguous, or role-ineligible context hints', () => {
    expect(resolveWorkspace('ADMIN', '/profile', '?workspace=learning')).toBe('admin')
    expect(resolveWorkspace('STUDENT', '/profile', '?workspace=instructor')).toBe('learner')
    expect(resolveWorkspace('INSTRUCTOR', '/profile', '?workspace=https://external.example')).toBe(
      'instructor',
    )
    expect(
      resolveWorkspace('INSTRUCTOR', '/profile', '?workspace=learning&workspace=teaching'),
    ).toBe('instructor')
    expect(resolveWorkspace('INSTRUCTOR', '/instructor/courses', '?workspace=learning')).toBe(
      'instructor',
    )
  })
  it('carries the instructor learner context into the existing public catalog', () => {
    expect(getWorkspaceModel('INSTRUCTOR', '/app').catalogTo).toBe('/courses?workspace=learning')
    expect(getWorkspaceModel('INSTRUCTOR', '/courses/123', '?workspace=learning').homeTo).toBe(
      '/app',
    )
    expect(getWorkspaceModel('STUDENT', '/app').catalogTo).toBe('/courses')
  })
  it('matches nested module paths but not the dashboard or sibling prefixes', () => {
    const sections = getWorkspaceModel('STUDENT', '/app').sections
    expect(getActiveNavigationItem(sections, '/app/paths/123')?.path).toBe('/app/paths')
    expect(getActiveNavigationItem(sections, '/app/paths-old')).toBeUndefined()
    expect(getActiveNavigationItem(sections, '/app/')?.path).toBe('/app')
  })
  it('selects only the most specific instructor route', () => {
    const sections = getWorkspaceModel('INSTRUCTOR', '/instructor/courses/new').sections
    const active = getActiveNavigationItem(sections, '/instructor/courses/new')
    expect(active?.path).toBe('/instructor/courses/new')
    expect(
      sections
        .flatMap((section) => section.items)
        .filter((item) => navigationAriaCurrent(item, active, '/instructor/courses/new')),
    ).toHaveLength(1)
  })
  it('distinguishes the current page from its parent module location', () => {
    const sections = getWorkspaceModel('STUDENT', '/app').sections
    const item = getActiveNavigationItem(sections, '/app/paths/123')!
    expect(navigationAriaCurrent(item, item, '/app/paths/123')).toBe('location')
    expect(navigationAriaCurrent(item, item, '/app/paths')).toBe('page')
  })
})

describe('Workspace navigation composition', () => {
  it.each<[UserRole, string, string, string]>([
    ['STUDENT', '/courses', 'Không gian học tập', '/app'],
    ['INSTRUCTOR', '/courses', 'Không gian giảng dạy', '/instructor/courses'],
    ['INSTRUCTOR', '/courses?workspace=learning', 'Không gian học tập', '/app'],
    ['ADMIN', '/courses?workspace=learning', 'Quản trị hệ thống', '/admin'],
  ])(
    'shows the matching public workspace label and destination for %s at %s',
    (role, path, label, target) => {
      renderWorkspace(path, role)
      const nav = openNavigation('chính')
      const catalog = nav.getByRole('link', { name: 'Khám phá khóa học' })
      expect(catalog.getAttribute('href')).toBe(
        role === 'INSTRUCTOR' && path.includes('workspace=learning')
          ? '/courses?workspace=learning'
          : '/courses',
      )
      expect(nav.queryByRole('link', { name: /^Khóa học$/ })).toBeNull()
      expect(nav.queryByRole('link', { name: 'Không gian làm việc' })).toBeNull()
      const workspaceLink = nav.getByRole('link', { name: label })
      expect(workspaceLink.getAttribute('href')).toBe(target)
      fireEvent.click(workspaceLink)
      expect(screen.getByTestId('current-url').textContent).toBe(target)
    },
  )
  it('shows discovery and guest navigation without an authenticated workspace link', () => {
    renderWorkspace('/courses', null)
    const nav = openNavigation('chính')
    expect(nav.getByRole('link', { name: 'Khám phá khóa học' }).getAttribute('href')).toBe(
      '/courses',
    )
    expect(nav.getByRole('link', { name: 'Đăng nhập' }).getAttribute('href')).toBe('/login')
    expect(nav.getByRole('link', { name: 'Bắt đầu' }).getAttribute('href')).toBe('/register')
    for (const label of [
      'Không gian làm việc',
      'Không gian học tập',
      'Không gian giảng dạy',
      'Quản trị hệ thống',
    ]) {
      expect(nav.queryByRole('link', { name: label })).toBeNull()
    }
  })
  it('keeps the student sidebar on direct profile access', () => {
    renderWorkspace('/profile', 'STUDENT')
    const nav = openNavigation('Không gian học tập')
    expect(nav.getByRole('link', { name: 'Gia sư AI' })).toBeTruthy()
    expect(nav.queryByText('Chưa mở')).toBeNull()
    expect(nav.getByRole('link', { name: 'Thẻ ghi nhớ' }).hasAttribute('aria-description')).toBe(
      false,
    )
    const notes = nav.getByRole('link', { name: 'Ghi chú' })
    expect(notes.hasAttribute('aria-description')).toBe(false)
    expect(notes.getAttribute('href')).toBe('/app/notes')
    const library = nav.getByRole('link', { name: 'Thư viện kiến thức' })
    expect(library.hasAttribute('aria-description')).toBe(false)
    expect(library.getAttribute('href')).toBe('/app/library')
    expect(nav.getByRole('link', { name: 'Bài kiểm tra' }).hasAttribute('aria-description')).toBe(
      false,
    )
    expect(
      nav.getByRole('link', { name: 'Phân tích học tập' }).getAttribute('aria-description'),
    ).toBeNull()
    expect(nav.getByRole('link', { name: 'Phân tích học tập' }).getAttribute('href')).toBe(
      '/app/analytics',
    )
    expect(
      nav.getByRole('link', { name: 'Lộ trình học tập' }).hasAttribute('aria-description'),
    ).toBe(false)
    expect(nav.getByRole('link', { name: 'Gia sư AI' }).hasAttribute('aria-description')).toBe(
      false,
    )
    expect(
      nav.getByRole('link', { name: 'Khóa học của tôi' }).hasAttribute('aria-description'),
    ).toBe(false)
    expect(nav.getByRole('link', { name: 'Cài đặt tài khoản' }).getAttribute('aria-current')).toBe(
      'page',
    )
  })
  it('retains the instructor learner sidebar when opening settings', () => {
    renderWorkspace('/app/paths', 'INSTRUCTOR')
    fireEvent.click(
      openNavigation('Không gian học tập').getByRole('link', { name: 'Cài đặt tài khoản' }),
    )
    expect(screen.getByTestId('current-url').textContent).toBe('/profile?workspace=learning')
    const nav = openNavigation('Không gian học tập')
    expect(nav.getByRole('link', { name: 'Không gian giảng dạy' })).toBeTruthy()
    expect(nav.getByRole('link', { name: 'Cài đặt tài khoản' }).getAttribute('aria-current')).toBe(
      'page',
    )
  })
  it('defaults a direct instructor profile to the teaching workspace', () => {
    renderWorkspace('/profile', 'INSTRUCTOR')
    const nav = openNavigation('Không gian giảng dạy')
    expect(nav.getByRole('link', { name: 'Tạo khóa học' })).toBeTruthy()
    expect(nav.queryByRole('link', { name: 'Gia sư AI' })).toBeNull()
  })
  it('retains the administration sidebar on profile and ignores learner hints', () => {
    renderWorkspace('/profile?workspace=learning', 'ADMIN')
    const nav = openNavigation('Quản trị')
    expect(nav.getByRole('link', { name: 'Người dùng' })).toBeTruthy()
    expect(nav.queryByRole('link', { name: 'Gia sư AI' })).toBeNull()
  })
  it('highlights exactly one navigation link on an instructor child route', () => {
    renderWorkspace('/instructor/courses/new', 'INSTRUCTOR')
    const nav = openNavigation('Không gian giảng dạy')
    expect(nav.getByRole('link', { name: 'Tạo khóa học' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(nav.getByRole('link', { name: 'Khóa học của tôi' }).hasAttribute('aria-current')).toBe(
      false,
    )
  })
  it('returns from public course discovery to the originating instructor learner workspace', () => {
    renderWorkspace('/app', 'INSTRUCTOR')
    fireEvent.click(
      openNavigation('Không gian học tập').getByRole('link', { name: 'Khám phá khóa học' }),
    )
    expect(screen.getByTestId('current-url').textContent).toBe('/courses?workspace=learning')
    fireEvent.click(screen.getByRole('button', { name: 'Điều hướng chính' }))
    fireEvent.click(screen.getByRole('link', { name: 'Không gian học tập' }))
    expect(screen.getByTestId('current-url').textContent).toBe('/app')
  })
  it('uses the same context-aware settings target in the account menu', () => {
    renderWorkspace('/app', 'INSTRUCTOR')
    const summary = screen.getByLabelText('Tài khoản: Giảng viên')
    const details = summary.closest('details')!
    details.open = true
    const link = within(details).getByRole('link', { name: 'Cài đặt tài khoản' })
    expect(link.getAttribute('href')).toBe('/profile?workspace=learning')
    fireEvent.click(link)
    expect(screen.getByTestId('current-url').textContent).toBe('/profile?workspace=learning')
  })
  it('closes the native account disclosure on outside pointer and Escape', () => {
    render(
      <MemoryRouter>
        <AccountMenu role="STUDENT" />
      </MemoryRouter>,
    )
    const summary = screen.getByLabelText('Tài khoản: Học viên')
    const details = summary.closest('details')!
    details.open = true
    fireEvent.pointerDown(document.body)
    expect(details.open).toBe(false)
    details.open = true
    fireEvent.keyDown(summary, { key: 'Escape' })
    expect(details.open).toBe(false)
    expect(document.activeElement).toBe(summary)
  })
})
