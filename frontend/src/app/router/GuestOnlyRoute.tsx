import { Navigate, Outlet, useLocation } from 'react-router'

import AuthLoading from '../../components/common/AuthLoading'
import { useAuth } from '../../features/auth/auth.context'
import { getPostLoginPath } from '../../features/auth/auth-policy'

export default function GuestOnlyRoute() {
  const auth = useAuth()
  const location = useLocation()

  if (auth.status === 'checking') {
    return <AuthLoading />
  }

  if (auth.status === 'authenticated') {
    return <Navigate to={getPostLoginPath(auth.user.role, location.state)} replace />
  }

  return <Outlet />
}
