import { getWorkspaceModel } from '../components/layout/workspace-navigation'
import { authExperienceMode } from '../components/layout/layout-policy'
import { NavLink, Outlet, useLocation } from 'react-router'
import ApiHealthStatus from '../components/common/ApiHealthStatus'
import {
  AccountMenu,
  BrandLink,
  ResponsiveNavigation,
  SkipLink,
} from '../components/layout/LayoutChrome'
import { AuthExperience } from '../components/layout/AuthExperience'
import { buttonBase, buttonVariants, cx, focusRing } from '../components/ui/styles'
import { authReturnState } from '../features/auth/auth-policy'
import { useAuth } from '../features/auth/auth.context'

function navClass({ isActive }: { isActive: boolean }) {
  return cx(
    'rounded-lg px-3 py-2.5 text-sm font-semibold',
    focusRing,
    isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100',
  )
}

export default function PublicLayout() {
  const auth = useAuth()
  const { pathname, search, state } = useLocation()
  const workspace =
    auth.status === 'authenticated' ? getWorkspaceModel(auth.user.role, pathname, search) : null
  const mode = authExperienceMode(pathname)
  const returnState = authReturnState(mode ? state : { returnTo: pathname + search })

  return (
    <div className="flex min-h-screen flex-col">
      <SkipLink />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6 lg:flex-nowrap lg:justify-between">
          <BrandLink />
          {auth.status === 'authenticated' && (
            <div className="ml-auto lg:order-3 lg:ml-0">
              <AccountMenu
                key={pathname + search}
                role={auth.user.role}
                profileTo={workspace?.profileTo ?? '/profile'}
              />
            </div>
          )}
          <ResponsiveNavigation
            label="Điều hướng chính"
            variant="public"
            className="w-full lg:ml-auto lg:w-auto"
          >
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
              <NavLink to={workspace?.catalogTo ?? '/courses'} className={navClass}>
                Khám phá khóa học
              </NavLink>
              {auth.status === 'unauthenticated' && (
                <>
                  <NavLink to="/login" state={returnState} className={navClass}>
                    Đăng nhập
                  </NavLink>
                  <NavLink
                    to="/register"
                    state={returnState}
                    className={cx(buttonBase, buttonVariants.primary)}
                  >
                    Bắt đầu
                  </NavLink>
                </>
              )}
              {workspace && (
                <NavLink to={workspace.homeTo} className={navClass}>
                  {workspace.publicLabel}
                </NavLink>
              )}
            </div>
          </ResponsiveNavigation>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none sm:px-6 lg:py-10"
      >
        {mode ? (
          <AuthExperience mode={mode}>
            <Outlet />
          </AuthExperience>
        ) : (
          <Outlet />
        )}
        {import.meta.env.DEV && !mode && (
          <details className="mt-8 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">
            <summary className="cursor-pointer font-medium">Kiểm tra môi trường phát triển</summary>
            <ApiHealthStatus />
          </details>
        )}
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-slate-600 sm:px-6">
          <span className="font-semibold text-slate-800">BrainSpace</span>
          <span>Không gian học tập thông minh</span>
        </div>
      </footer>
    </div>
  )
}
