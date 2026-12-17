import { createRoutesFromElements, Navigate, Route } from 'react-router'

import PagePlaceholder from '../../components/common/PagePlaceholder'
import { CourseCatalogPage, CourseDetailPage } from '../../features/course/CoursePublicPages'
import {
  InstructorCoursesPage,
  CreateCoursePage,
  EditCoursePage,
  CourseStudentsPage,
} from '../../features/course/CourseTeachingPages'
import { LearnerHome } from '../../features/course/LearnerHome'
import { PathList } from '../../features/learning-path/PathList'
import { LibraryList } from '../../features/library/LibraryList'
import { NotesList } from '../../features/notes/NotesList'
import { TutorList } from '../../features/tutor/TutorList'
import { TutorChat } from '../../features/tutor/TutorChat'
import { DeckList, DeckDetail } from '../../features/flashcard/Decks'
import { NewDeck } from '../../features/flashcard/NewDeck'
import { Review } from '../../features/flashcard/Review'
import { NoteEditor } from '../../features/notes/NoteEditor'
import { DocumentView, UploadPage } from '../../features/library/DocumentView'
import { TagManager } from '../../features/library/TagManager'
import { PathEditor } from '../../features/learning-path/PathEditor'
import { PathDetail } from '../../features/learning-path/PathDetail'
import { EnrollmentsPage, LearnCoursePage } from '../../features/course/CourseLearningPages'
import { CourseModerationPage, CourseReviewPage } from '../../features/course/CourseAdminPages'
import {
  RequestEmailPage,
  VerifyEmailPage,
  ResetPasswordPage,
} from '../../features/account/EmailPages'
import { LoginPage, RegisterPage, ProfilePage } from '../../features/account/AccountPages'
import {
  AdminDashboardPage,
  AdminUsersPage,
  AdminAuditPage,
  CourseAuditRedirect,
} from '../../features/account/AdminPages'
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

// Shared production/test route tree.
export function createAppRoutes() {
  const notFoundElement = (
    <PagePlaceholder
      title="Không tìm thấy trang"
      description="Trang bạn yêu cầu không tồn tại hoặc đã được di chuyển."
    />
  )

  return createRoutesFromElements(
    <>
      {/* Public routes */}
      <Route element={<PublicLayout />}>
        <Route index element={<Navigate to="/courses" replace />} />

        <Route path="courses" element={<CourseCatalogPage />} />

        <Route path="courses/:courseId" element={<CourseDetailPage />} />

        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="resend-verification" element={<RequestEmailPage />} />
        <Route path="forgot-password" element={<RequestEmailPage reset />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />

        {/* Guest-only routes */}
        <Route element={<GuestOnlyRoute />}>
          <Route path="login" element={<LoginPage />} />

          <Route path="register" element={<RegisterPage />} />
        </Route>

        <Route
          path="forbidden"
          element={
            <PagePlaceholder
              title="Không có quyền truy cập"
              description="Bạn không có quyền truy cập trang này."
            />
          }
        />
      </Route>

      {/* Student and Instructor */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/app']} />}>
        <Route path="app" element={<LearnerLayout />}>
          <Route index element={<LearnerHome />} />
          <Route
            path="instructor-application/:applicationId?"
            lazy={async () => ({
              Component: (await import('../../features/instructor-application/Applications'))
                .Applications,
            })}
          />
          <Route path="paths" element={<PathList />} />
          <Route path="paths/new" element={<PathEditor />} />
          <Route path="paths/:pathId" element={<PathDetail />} />
          <Route path="paths/:pathId/edit" element={<PathEditor />} />
          <Route path="enrollments" element={<EnrollmentsPage />} />
          <Route path="enrollments/:courseId" element={<LearnCoursePage />} />
          <Route path="enrollments/:courseId/lessons/:lessonId" element={<LearnCoursePage />} />
          <Route path="library" element={<LibraryList />} />
          <Route path="library/upload" element={<UploadPage />} />
          <Route path="library/tags" element={<TagManager />} />
          <Route path="library/:documentId" element={<DocumentView />} />
          <Route path="notes" element={<NotesList />} />
          <Route path="notes/new" element={<NoteEditor />} />
          <Route path="notes/:noteId" element={<NoteEditor />} />
          <Route path="tutor" element={<TutorList />} />
          <Route path="tutor/:conversationId" element={<TutorChat />} />
          <Route
            path="quizzes"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Quizzes')).QuizList,
            })}
          />
          <Route
            path="quizzes/new"
            lazy={async () => ({ Component: (await import('../../features/quiz/Editor')).NewQuiz })}
          />
          <Route
            path="quizzes/:quizId"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Quizzes')).QuizDetail,
            })}
          />
          <Route
            path="quizzes/:quizId/edit"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Editor')).EditQuiz,
            })}
          />
          <Route
            path="quiz-attempts"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Results')).HistoryPage,
            })}
          />
          <Route
            path="quiz-attempts/:attemptId/result"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Results')).ResultPage,
            })}
          />
          <Route
            path="quiz-attempts/:attemptId"
            lazy={async () => ({
              Component: (await import('../../features/quiz/Player')).AttemptPage,
            })}
          />
          <Route path="flashcards" element={<DeckList />} />
          <Route path="flashcards/new" element={<NewDeck />} />
          <Route path="flashcards/review" element={<Review />} />
          <Route path="flashcards/:deckId" element={<DeckDetail />} />
          <Route
            path="analytics"
            lazy={async () => ({
              Component: (await import('../../features/analytics/Analytics')).Analytics,
            })}
          />
          <Route path="*" element={notFoundElement} />
        </Route>
      </Route>

      {/* Instructor only */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/instructor']} />}>
        <Route path="instructor" element={<InstructorLayout />}>
          <Route index element={<Navigate to="/instructor/courses" replace />} />

          <Route path="courses" element={<InstructorCoursesPage />} />
          <Route path="courses/new" element={<CreateCoursePage />} />
          <Route path="courses/:courseId/edit" element={<EditCoursePage />} />
          <Route path="courses/:courseId/students" element={<CourseStudentsPage />} />
          <Route path="*" element={notFoundElement} />
        </Route>
      </Route>

      {/* Admin only */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/admin']} />}>
        <Route path="admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboardPage />} />
          <Route
            path="instructor-applications/:applicationId?"
            lazy={async () => ({
              Component: (await import('../../features/instructor-application/Applications'))
                .Applications,
            })}
          />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="audit-logs" element={<AdminAuditPage />} />
          <Route path="courses" element={<CourseModerationPage />} />
          <Route path="courses/:courseId" element={<CourseReviewPage />} />
          <Route path="course-audit-logs" element={<CourseAuditRedirect />} />
          <Route path="*" element={notFoundElement} />
        </Route>
      </Route>

      {/* All authenticated users */}
      <Route element={<ProtectedRoute allowedRoles={WORKSPACE_ROLES['/profile']} />}>
        <Route path="profile" element={<ProfileLayout />}>
          <Route index element={<ProfilePage />} />
          <Route path="*" element={notFoundElement} />
        </Route>
      </Route>

      {/* Not found */}
      <Route element={<PublicLayout />}>
        <Route path="*" element={notFoundElement} />
      </Route>
    </>,
  )
}
