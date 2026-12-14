import { Link, Outlet, useLocation } from 'react-router'
import {
  AccountMenu,
  BrandLink,
  LayoutIcon,
  ResponsiveNavigation,
  SkipLink,
} from '../components/layout/LayoutChrome'
import {
  getActiveNavigationItem,
  getWorkspaceModel,
  navigationAriaCurrent,
} from '../components/layout/workspace-navigation'
import { cx, focusRing } from '../components/ui/styles'
import { useAuth } from '../features/auth/auth.context'

// All four route layouts share this shell. Existing ProtectedRoute wrappers remain authoritative.
function WorkspaceLayout() {
  const auth = useAuth()
  const { pathname, search } = useLocation()
  if (auth.status !== 'authenticated') return null

  const model = getWorkspaceModel(auth.user.role, pathname, search)
  const active = getActiveNavigationItem(model.sections, pathname)
  return (
    <div className="min-h-screen bg-slate-50">
      <SkipLink />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap sm:px-6">
          <BrandLink to={model.catalogTo} />
          <div className="order-3 w-full min-w-0 text-sm font-semibold text-slate-700 sm:order-none sm:w-auto sm:flex-1 sm:border-l sm:border-slate-200 sm:pl-4">
            {model.title}
          </div>
          <div className="ml-auto">
            <AccountMenu key={pathname + search} role={model.role} profileTo={model.profileTo} />
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1600px] items-start gap-4 px-4 py-5 sm:px-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-6 lg:py-7">
        <aside className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <ResponsiveNavigation label={`Điều hướng ${model.title}`}>
            <div className="space-y-3">
              {model.sections.map((section) => (
                <div
                  key={section.id}
                  className={cx(
                    'space-y-0.5',
                    section.id === 'account' && 'border-t border-slate-200 pt-3',
                  )}
                >
                  {section.title && (
                    <p className="px-3 pb-0.5 text-xs font-semibold text-slate-500">
                      {section.title}
                    </p>
                  )}
                  {section.items.map((item) => {
                    const current = navigationAriaCurrent(item, active, pathname)
                    return (
                      <Link
                        key={item.path}
                        to={item.to}
                        aria-current={current}
                        aria-description={item.unavailable ? 'Tính năng chưa khả dụng' : undefined}
                        className={cx(
                          'flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                          focusRing,
                          current
                            ? 'bg-indigo-50 text-indigo-700'
                            : 'text-slate-700 hover:bg-slate-100',
                        )}
                      >
                        <LayoutIcon name={item.icon} />
                        <span className="min-w-0 break-words">{item.label}</span>
                        {item.unavailable && (
                          <span
                            aria-hidden="true"
                            className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-1 text-xs text-slate-600"
                          >
                            Chưa mở
                          </span>
                        )}
                      </Link>
                    )
                  })}
                </div>
              ))}
            </div>
          </ResponsiveNavigation>
        </aside>
        <main id="main-content" tabIndex={-1} className="min-w-0 outline-none">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function LearnerLayout() {
  return <WorkspaceLayout />
}
export function InstructorLayout() {
  return <WorkspaceLayout />
}
export function AdminLayout() {
  return <WorkspaceLayout />
}
export function ProfileLayout() {
  return <WorkspaceLayout />
}
