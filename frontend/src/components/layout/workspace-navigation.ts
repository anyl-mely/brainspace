import type { UserRole } from '../../features/auth/auth.types'
import type { LayoutIconName } from './layout-policy'

export type WorkspaceKind = 'learner' | 'instructor' | 'admin'

type NavDefinition = Readonly<{
  label: string
  path: string
  icon: LayoutIconName
  exact?: boolean
  unavailable?: boolean
}>
type SectionDefinition = Readonly<{ id: string; title: string; items: readonly NavDefinition[] }>
export type NavigationItem = NavDefinition & { to: string }
export type NavigationSection = Omit<SectionDefinition, 'items'> & { items: NavigationItem[] }

// All destinations are existing, reviewed routes. This presentation config grants no rights.
const learnerSections: readonly SectionDefinition[] = [
  {
    id: 'overview',
    title: '',
    items: [{ label: 'Tổng quan', path: '/app', icon: 'home', exact: true }],
  },
  {
    id: 'study',
    title: 'Học tập',
    items: [
      { label: 'Khám phá khóa học', path: '/courses', icon: 'globe' },
      { label: 'Khóa học của tôi', path: '/app/enrollments', icon: 'book' },
      { label: 'Lộ trình học tập', path: '/app/paths', icon: 'path' },
    ],
  },
  {
    id: 'knowledge',
    title: 'Tri thức & AI',
    items: [
      { label: 'Thư viện kiến thức', path: '/app/library', icon: 'library' },
      { label: 'Ghi chú', path: '/app/notes', icon: 'note' },
      { label: 'Gia sư AI', path: '/app/tutor', icon: 'ai' },
    ],
  },
  {
    id: 'practice',
    title: 'Luyện tập',
    items: [
      { label: 'Bài kiểm tra', path: '/app/quizzes', icon: 'quiz' },
      { label: 'Thẻ ghi nhớ', path: '/app/flashcards', icon: 'cards' },
    ],
  },
  {
    id: 'analytics',
    title: 'Phân tích',
    items: [{ label: 'Phân tích học tập', path: '/app/analytics', icon: 'chart' }],
  },
]
const instructorSections: readonly SectionDefinition[] = [
  {
    id: 'teaching',
    title: 'Quản lý khóa học',
    items: [
      { label: 'Khóa học của tôi', path: '/instructor/courses', icon: 'book' },
      { label: 'Tạo khóa học', path: '/instructor/courses/new', icon: 'plus' },
    ],
  },
  {
    id: 'workspace',
    title: 'Không gian làm việc',
    items: [{ label: 'Không gian học tập', path: '/app', icon: 'switch', exact: true }],
  },
]
const adminSections: readonly SectionDefinition[] = [
  {
    id: 'overview',
    title: '',
    items: [{ label: 'Tổng quan', path: '/admin', icon: 'home', exact: true }],
  },
  {
    id: 'management',
    title: 'Quản trị hệ thống',
    items: [
      { label: 'Người dùng', path: '/admin/users', icon: 'users' },
      { label: 'Duyệt hồ sơ giảng viên', path: '/admin/instructor-applications', icon: 'shield' },
      { label: 'Kiểm duyệt khóa học', path: '/admin/courses', icon: 'shield' },
      { label: 'Nhật ký quản trị', path: '/admin/audit-logs', icon: 'shield' },
    ],
  },
]
const instructorSwitch: SectionDefinition = {
  id: 'workspace',
  title: 'Không gian làm việc',
  items: [{ label: 'Không gian giảng dạy', path: '/instructor/courses', icon: 'switch' }],
}
const accountSection: SectionDefinition = {
  id: 'account',
  title: 'Tài khoản',
  items: [{ label: 'Cài đặt tài khoản', path: '/profile', icon: 'settings' }],
}
const workspaceMetadata: Record<WorkspaceKind, { title: string; homeTo: string }> = {
  learner: { title: 'Không gian học tập', homeTo: '/app' },
  instructor: { title: 'Không gian giảng dạy', homeTo: '/instructor/courses' },
  admin: { title: 'Quản trị', homeTo: '/admin' },
}

function normalizePath(pathname: string) {
  return pathname.toLowerCase().replace(/\/+$/, '') || '/'
}
function withinPath(path: string, root: string) {
  return path === root || path.startsWith(`${root}/`)
}

export function resolveWorkspace(role: UserRole, pathname: string, search = ''): WorkspaceKind {
  // Neither a URL hint nor a malformed path may change role eligibility.
  if (role === 'ADMIN') return 'admin'
  if (role === 'STUDENT') return 'learner'
  const path = normalizePath(pathname)
  if (withinPath(path, '/app')) return 'learner'
  if (withinPath(path, '/instructor')) return 'instructor'
  if (withinPath(path, '/profile') || withinPath(path, '/courses')) {
    const hints = new URLSearchParams(search).getAll('workspace')
    if (hints.length === 1 && hints[0] === 'learning') return 'learner'
  }
  return 'instructor'
}

export function getWorkspaceModel(role: UserRole, pathname: string, search = '') {
  const kind = resolveWorkspace(role, pathname, search)
  // Shareable, reload-safe display context only, scoped to an Instructor's learner view.
  // No local/session storage, role mutation, session mutation, or open redirect.
  const suffix = role === 'INSTRUCTOR' && kind === 'learner' ? '?workspace=learning' : ''
  const profileTo = `/profile${suffix}`
  const catalogTo = `/courses${suffix}`
  const definitions =
    kind === 'learner'
      ? [...learnerSections, ...(role === 'INSTRUCTOR' ? [instructorSwitch] : [])]
      : kind === 'instructor'
        ? instructorSections
        : adminSections
  const account: SectionDefinition =
    kind === 'learner'
      ? {
          ...accountSection,
          items: [
            {
              label: role === 'STUDENT' ? 'Đăng ký giảng viên' : 'Hồ sơ giảng viên',
              path: '/app/instructor-application',
              icon: 'users',
            },
            ...accountSection.items,
          ],
        }
      : accountSection
  const sections: NavigationSection[] = [...definitions, account].map((section) => ({
    ...section,
    items: section.items.map((item) => ({
      ...item,
      to: item.path === '/profile' ? profileTo : item.path === '/courses' ? catalogTo : item.path,
    })),
  }))
  return {
    kind,
    role,
    ...workspaceMetadata[kind],
    publicLabel: kind === 'admin' ? 'Quản trị hệ thống' : workspaceMetadata[kind].title,
    profileTo,
    catalogTo,
    sections,
  }
}

// Prefer the most specific destination: /instructor/courses/new must not also
// highlight /instructor/courses. Dashboard links match exactly, not every child.
export function getActiveNavigationItem(
  sections: readonly NavigationSection[],
  pathname: string,
): NavigationItem | undefined {
  const path = normalizePath(pathname).replace(/^\/app\/quiz-attempts(?=\/|$)/, '/app/quizzes')
  let best: NavigationItem | undefined
  for (const section of sections) {
    for (const item of section.items) {
      const target = normalizePath(item.path)
      const matches = item.exact ? path === target : withinPath(path, target)
      if (matches && (!best || target.length > normalizePath(best.path).length)) best = item
    }
  }
  return best
}

export function navigationAriaCurrent(
  item: NavigationItem,
  active: NavigationItem | undefined,
  pathname: string,
): 'page' | 'location' | undefined {
  if (active?.path !== item.path) return undefined
  return normalizePath(pathname) === normalizePath(item.path) ? 'page' : 'location'
}
