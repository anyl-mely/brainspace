import { Navigate, Outlet, useLocation } from 'react-router'

import AuthLoading from '../../components/common/AuthLoading'
import { useAuth } from '../../features/auth/auth.context'
import { authReturnState, hasAllowedRole } from '../../features/auth/auth-policy'
import type { UserRole } from '../../features/auth/auth.types'

type ProtectedRouteProps = {
  allowedRoles: readonly UserRole[]
}

export default function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const auth = useAuth()
  const location = useLocation()

  if (auth.status === 'checking') {
    return <AuthLoading />
  }

  if (auth.status === 'unauthenticated') {
    const returnTo = location.pathname + location.search + location.hash

    return <Navigate to="/login" replace state={authReturnState({ returnTo })} />
  }

  if (!hasAllowedRole(auth.user.role, allowedRoles)) {
    return <Navigate to="/forbidden" replace />
  }

  return <Outlet />
}
