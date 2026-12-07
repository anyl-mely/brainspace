import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import PagePlaceholder from '../../components/common/PagePlaceholder'
import { WORKSPACE_ROLES } from '../../features/auth/auth-policy'
import PublicLayout from '../../layouts/PublicLayout'

import {
  AdminLayout,
  InstructorLayout,
  LearnerLayout,
  ProfileLayout,
} from '../../layouts/WorkspaceLayouts'

import GuestOnlyRoute from './GuestOnlyRoute'
import ProtectedRoute from './ProtectedRoute'

function NotFoundPage() {
  return (
    <PagePlaceholder
      title="404 — Page not found"
      description="The requested page could not be found."
    />
  )
}

export function AppRoutes() {
  return (
    <Routes>
      {/* Public routes */}
      <Route element={<PublicLayout />}>
        <Route index element={<Navigate to="/courses" replace />} />

        <Route
          path="courses"
          element={
            <PagePlaceholder
              title="Course catalog"
              description="Explore courses and build your learning journey."
            />
          }
        />

        <Route path="courses/:courseId" element={<PagePlaceholder title="Course details" />} />

        {/* Guest-only routes */}
        <Route element={<GuestOnlyRoute />}>
          <Route
            path="login"
            element={
              <PagePlaceholder title="Sign in" description="Authentication is not available yet." />
            }
          />

          <Route path="register" element={<PagePlaceholder title="Create account" />} />
        </Route>

        <Route
          path="forbidden"
          element={
            <PagePlaceholder
              title="403 — Access denied"
              description="You do not have permission to access this page."
            />
          }
        />
      </Route>

      {/* Student and Instructor */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/app']} />}>
        <Route path="app" element={<LearnerLayout />}>
          <Route index element={<PagePlaceholder title="Dashboard" />} />
          <Route path="paths" element={<PagePlaceholder title="Learning paths" />} />
          <Route path="enrollments" element={<PagePlaceholder title="My courses" />} />
          <Route path="library" element={<PagePlaceholder title="Knowledge library" />} />
          <Route path="notes" element={<PagePlaceholder title="Smart notes" />} />
          <Route path="tutor" element={<PagePlaceholder title="AI Tutor" />} />
          <Route path="quizzes" element={<PagePlaceholder title="Quizzes" />} />
          <Route path="flashcards" element={<PagePlaceholder title="Flashcards" />} />
          <Route path="analytics" element={<PagePlaceholder title="Learning analytics" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/* Instructor only */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/instructor']} />}>
        <Route path="instructor" element={<InstructorLayout />}>
          <Route index element={<Navigate to="/instructor/courses" replace />} />

          <Route path="courses" element={<PagePlaceholder title="My courses" />} />
          <Route path="courses/new" element={<PagePlaceholder title="Create course" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/* Admin only */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/admin']} />}>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<PagePlaceholder title="Admin dashboard" />} />
          <Route path="users" element={<PagePlaceholder title="User management" />} />
          <Route path="courses" element={<PagePlaceholder title="Course moderation" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/* All authenticated users */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/profile']} />}>
        <Route path="profile" element={<ProfileLayout />}>
          <Route index element={<PagePlaceholder title="My profile" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      {/* Not found */}
      <Route element={<PublicLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

export default function AppRouter() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
