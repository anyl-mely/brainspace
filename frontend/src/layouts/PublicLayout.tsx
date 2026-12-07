import { Link, NavLink, Outlet } from 'react-router'
import ApiHealthStatus from '../components/common/ApiHealthStatus'
import { useAuth } from '../features/auth/auth.context'
import { getHomePath } from '../features/auth/auth-policy'

export default function PublicLayout() {
  const auth = useAuth()
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link to="/" className="text-xl font-bold text-indigo-600">
            BrainSpace
          </Link>

          <nav
            aria-label="Public navigation"
            className="flex flex-wrap items-center gap-4 text-sm font-medium"
          >
            <NavLink to="/courses">Courses</NavLink>

            {auth.status === 'unauthenticated' && (
              <>
                <NavLink to="/login">Sign in</NavLink>

                <NavLink
                  to="/register"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-700"
                >
                  Get started
                </NavLink>
              </>
            )}

            {auth.status === 'authenticated' && (
              <>
                <NavLink to={getHomePath(auth.user.role)}>Workspace</NavLink>

                <NavLink to="/profile">My profile</NavLink>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        <Outlet />

        {import.meta.env.DEV && <ApiHealthStatus />}
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-sm text-slate-500">
        BrainSpace 1.0 · AI-assisted learning platform
      </footer>
    </div>
  )
}
