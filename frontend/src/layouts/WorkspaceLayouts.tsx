import { Link, NavLink, Outlet } from 'react-router'
import { useAuth } from '../features/auth/auth.context'
import { getHomePath } from '../features/auth/auth-policy'

type NavigationItem = {
  label: string
  to: string
}

type WorkspaceLayoutProps = {
  title: string
  navigation: NavigationItem[]
}

function WorkspaceLayout({ title, navigation }: WorkspaceLayoutProps) {
  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <Link to="/courses" className="text-xl font-bold text-indigo-600">
          BrainSpace
        </Link>

        <span className="text-sm font-medium text-slate-600">{title}</span>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 p-6 md:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="rounded-xl border border-slate-200 bg-white p-3">
          <nav aria-label={`${title} navigation`} className="flex flex-wrap gap-1 md:flex-col">
            {navigation.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                    isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <main className="min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

export function LearnerLayout() {
  const auth = useAuth()

  const navigation: NavigationItem[] = [
    { label: 'Dashboard', to: '/app' },
    { label: 'Learning paths', to: '/app/paths' },
    { label: 'My courses', to: '/app/enrollments' },
    { label: 'Library', to: '/app/library' },
    { label: 'Notes', to: '/app/notes' },
    { label: 'AI Tutor', to: '/app/tutor' },
    { label: 'Quizzes', to: '/app/quizzes' },
    { label: 'Flashcards', to: '/app/flashcards' },
    { label: 'Analytics', to: '/app/analytics' },
    { label: 'Profile', to: '/profile' },
  ]

  if (auth.status === 'authenticated' && auth.user.role === 'INSTRUCTOR') {
    navigation.push({
      label: 'Instructor workspace',
      to: '/instructor/courses',
    })
  }

  return <WorkspaceLayout title="Learning workspace" navigation={navigation} />
}

export function InstructorLayout() {
  return (
    <WorkspaceLayout
      title="Instructor workspace"
      navigation={[
        { label: 'My courses', to: '/instructor/courses' },
        { label: 'Create course', to: '/instructor/courses/new' },
        { label: 'Learning workspace', to: '/app' },
        { label: 'Profile', to: '/profile' },
      ]}
    />
  )
}

export function AdminLayout() {
  return (
    <WorkspaceLayout
      title="Administration"
      navigation={[
        { label: 'Overview', to: '/admin' },
        { label: 'Users', to: '/admin/users' },
        { label: 'Course moderation', to: '/admin/courses' },
        { label: 'Profile', to: '/profile' },
      ]}
    />
  )
}

export function ProfileLayout() {
  const auth = useAuth()

  const navigation: NavigationItem[] = [
    { label: 'My profile', to: '/profile' },
    { label: 'Course catalog', to: '/courses' },
  ]

  if (auth.status === 'authenticated') {
    navigation.push({
      label: 'Back to workspace',
      to: getHomePath(auth.user.role),
    })
  }

  return <WorkspaceLayout title="Account settings" navigation={navigation} />
}
