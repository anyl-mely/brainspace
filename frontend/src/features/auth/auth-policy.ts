import { matchPath } from 'react-router'
import { z } from 'zod'
import type { UserRole } from './auth.types'

type WorkspacePath = '/app' | '/instructor' | '/admin' | '/profile'

export const WORKSPACE_ROLES: Record<WorkspacePath, readonly UserRole[]> = {
  '/app': ['STUDENT', 'INSTRUCTOR'],
  '/instructor': ['INSTRUCTOR'],
  '/admin': ['ADMIN'],
  '/profile': ['STUDENT', 'INSTRUCTOR', 'ADMIN'],
}

const ROLE_HOME: Record<UserRole, string> = {
  STUDENT: '/app',
  INSTRUCTOR: '/instructor/courses',
  ADMIN: '/admin',
}

export function getHomePath(role: UserRole): string {
  return ROLE_HOME[role]
}

export function hasAllowedRole(role: UserRole, allowedRoles: readonly UserRole[]): boolean {
  return allowedRoles.includes(role)
}

// Only route shapes registered in app-routes. Never normalize an untrusted path
// before checking it (dot segments, encoded separators and control characters).
const returnRoutes = [
  '/courses/:courseId',
  '/profile',
  '/app',
  '/app/instructor-application',
  '/app/instructor-application/:applicationId',
  '/admin/instructor-applications',
  '/admin/instructor-applications/:applicationId',
  '/app/paths',
  '/app/paths/new',
  '/app/paths/:pathId',
  '/app/paths/:pathId/edit',
  '/app/enrollments',
  '/app/enrollments/:courseId',
  '/app/enrollments/:courseId/lessons/:lessonId',
  '/app/library',
  '/app/library/upload',
  '/app/library/tags',
  '/app/library/:documentId',
  '/app/notes',
  '/app/notes/new',
  '/app/notes/:noteId',
  '/app/tutor',
  '/app/tutor/:conversationId',
  '/app/quizzes',
  '/app/quizzes/new',
  '/app/quizzes/:quizId',
  '/app/quizzes/:quizId/edit',
  '/app/quiz-attempts',
  '/app/quiz-attempts/:attemptId/result',
  '/app/quiz-attempts/:attemptId',
  '/app/flashcards',
  '/app/flashcards/new',
  '/app/flashcards/review',
  '/app/flashcards/:deckId',
  '/app/analytics',
  '/instructor',
  '/instructor/courses',
  '/instructor/courses/new',
  '/instructor/courses/:courseId/edit',
  '/instructor/courses/:courseId/students',
  '/admin',
  '/admin/users',
  '/admin/audit-logs',
  '/admin/course-audit-logs',
  '/admin/courses',
  '/admin/courses/:courseId',
]
const idSchema = z.uuid()
function validRoute(path: string) {
  return returnRoutes.some((pattern) => {
    const match = matchPath({ path: pattern, caseSensitive: true }, path)
    return match && Object.values(match.params).every((id) => idSchema.safeParse(id).success)
  })
}

const returnParams = new Set([
  'workspace',
  'page',
  'search',
  'category',
  'tagId',
  'type',
  'level',
  'status',
  'scope',
  'accountPage',
  'action',
  'actorId',
  'targetId',
  'courseId',
  'fromDay',
  'throughDay',
  'days',
])

export function authReturnState(state: unknown) {
  if (
    typeof state !== 'object' ||
    !state ||
    !('returnTo' in state) ||
    typeof state.returnTo !== 'string'
  )
    return
  const target = state.returnTo
  const path = target.split(/[?#]/, 1)[0]
  if (
    !path ||
    !/^\/[a-z0-9/-]+$/i.test(path) ||
    path.includes('//') ||
    !validRoute(path) ||
    /[\p{Cc}\\]/u.test(target)
  )
    return
  const url = new URL(target, 'https://brainspace.invalid')
  if (/^\/(app|admin)\/instructor-application/.test(path) && (url.search || url.hash)) return
  if (url.pathname !== path || (url.hash && !/^#[\w-]+$/.test(url.hash))) return
  for (const [key, value] of url.searchParams) {
    if (
      !returnParams.has(key) ||
      url.searchParams.getAll(key).length !== 1 ||
      /[\p{Cc}]/u.test(value)
    )
      return
    if (key === 'days' && (path !== '/app/analytics' || !['7', '30'].includes(value))) return
    if (key === 'workspace' && value !== 'learning') return
  }
  return { returnTo: path + url.search + url.hash }
}

export function getPostLoginPath(role: UserRole, state: unknown): string {
  const target = authReturnState(state)?.returnTo
  if (!target) return getHomePath(role)
  if (role === 'INSTRUCTOR' && target.startsWith('/app/instructor-application'))
    return getHomePath(role)
  const path = target.split(/[?#]/, 1)[0] ?? ''
  if (path.startsWith('/courses/')) return target
  const workspace = Object.entries(WORKSPACE_ROLES).find(
    ([root]) => path === root || path.startsWith(root + '/'),
  )
  return workspace && hasAllowedRole(role, workspace[1]) ? target : getHomePath(role)
}
