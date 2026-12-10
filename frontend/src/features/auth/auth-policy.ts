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

export function getPostLoginPath(role: UserRole, state: unknown): string {
  const fallback = getHomePath(role)

  if (
    typeof state !== 'object' ||
    state === null ||
    !('returnTo' in state) ||
    typeof state.returnTo !== 'string'
  ) {
    return fallback
  }

  const target = state.returnTo

  if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) {
    return fallback
  }

  try {
    const origin = 'https://brainspace.invalid'
    const url = new URL(target, origin)

    if (url.origin !== origin) {
      return fallback
    }

    // Safe public course UUID return after login; no change to protected workspace rules.
    if (
      /^\/courses\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        url.pathname,
      )
    )
      return `${url.pathname}${url.search}${url.hash}`

    const workspace = Object.entries(WORKSPACE_ROLES).find(
      ([root]) => url.pathname === root || url.pathname.startsWith(`${root}/`),
    )

    if (!workspace || !hasAllowedRole(role, workspace[1])) {
      return fallback
    }

    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}
