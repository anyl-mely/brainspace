import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { PageHeader, Panel, EmptyState, Alert, Button } from '../../components/ui/primitives'
import { useAuth } from '../auth/auth.context'
import {
  buildCourseQuery,
  catalogSchema,
  catalogSuffix,
  catalogHint,
  readCatalogSearch,
  catalogSearch,
  detailSchema,
  levelLabel,
  membershipSchema,
} from './course-data'
import { courseError, useCourseCommand, useCourseQuery } from './course-hooks'
import { CourseFilters, CourseLink, CourseStatus, Pages, QueryState } from './CourseShared'
export function CourseCatalogPage() {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const hint = catalogSuffix(auth.user?.role, location.search)
  const { filters, page } = readCatalogSearch(location.search)
  const suffix = catalogSearch(hint, filters, page)
  const filtered = Object.values(filters).some(Boolean)
  function apply(next: Record<string, string>, nextPage = 1) {
    const search = catalogSearch(hint, next, nextPage)
    if (search !== location.search) void navigate({ search })
  }
  const query = useCourseQuery(
    `/courses?${buildCourseQuery(page, filters)}`,
    catalogSchema,
    'public',
  )
  if (auth.status !== 'checking' && location.search !== suffix)
    return <Navigate to={{ pathname: location.pathname, search: suffix }} replace />
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <PageHeader
        title="Khám phá khóa học"
        description="Tìm khóa học miễn phí phù hợp với mục tiêu học tập của bạn."
      />
      <CourseFilters key={suffix} appliedFilters={filters} onApply={apply} />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {query.data && !query.error && (
        <>
          {query.data.items.length === 0 ? (
            page > 1 ? (
              <EmptyState
                title="Trang này không còn kết quả."
                description="Quay lại trang đầu để xem kết quả hiện tại."
                action={
                  <Button variant="secondary" onClick={() => apply(filters)}>
                    Về trang đầu
                  </Button>
                }
              />
            ) : filtered ? (
              <EmptyState
                title="Không tìm thấy khóa học phù hợp."
                description="Thử đổi từ khóa, danh mục hoặc trình độ."
                action={
                  <Button variant="secondary" onClick={() => apply({})}>
                    Xem toàn bộ danh mục
                  </Button>
                }
              />
            ) : (
              <EmptyState
                title="Chưa có khóa học công khai."
                description="Hãy quay lại sau khi có khóa học được xuất bản."
              />
            )
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {query.data.items.map((course) => (
                <Panel key={course.id} className="flex min-w-0 flex-col gap-3">
                  <div
                    className="flex h-24 items-center justify-center rounded-lg bg-indigo-50 text-3xl font-bold text-indigo-600"
                    aria-hidden="true"
                  >
                    {course.title.slice(0, 2).toLocaleUpperCase('vi-VN')}
                  </div>
                  <p className="text-xs font-medium text-indigo-700">
                    {course.category} · {levelLabel[course.level]}
                  </p>
                  <h2 className="break-words text-lg font-semibold">{course.title}</h2>
                  <p className="line-clamp-3 text-sm text-slate-600">
                    {course.description || 'Chưa có mô tả.'}
                  </p>
                  <p className="text-sm text-slate-600">
                    {course.instructor.displayName} · {course.chapterCount} chương
                  </p>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-green-700">Miễn phí</span>
                    <CourseLink to={`/courses/${course.id}${suffix}`}>Xem chi tiết</CourseLink>
                  </div>
                </Panel>
              ))}
            </div>
          )}
          {query.data.items.length > 0 && (
            <Pages
              data={query.data.pagination}
              setPage={(next) => apply(filters, next)}
              maxPage={1000}
              busy={query.isFetching}
            />
          )}
        </>
      )}
    </div>
  )
}
export function CourseDetailPage() {
  const { courseId = '' } = useParams()
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { filters, page } = readCatalogSearch(location.search)
  const suffix = catalogSearch(catalogSuffix(auth.user?.role, location.search), filters, page)
  // The role is unknown until login. Carry a single valid display hint through
  // the guest journey. Workspace resolution still checks the actual role.
  const returnSearch = catalogSearch(catalogHint(location.search), filters, page)
  const learner = auth.status === 'authenticated' && auth.user.role !== 'ADMIN'
  const query = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}`,
    detailSchema,
    'optional',
    !!courseId,
  )
  const membership = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}/enrollment`,
    membershipSchema.nullable(),
    'private',
    learner && !!courseId && !!query.data,
  )
  const mutation = useCourseCommand()
  const course = query.data
  const owner =
    !!course &&
    'instructorId' in course &&
    auth.status === 'authenticated' &&
    auth.user.id === course.instructorId &&
    auth.user.role === 'INSTRUCTOR'
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <CourseLink to={`/courses${suffix}`}>← Khám phá khóa học</CourseLink>
      <PageHeader title="Chi tiết khóa học" />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {course && !query.error && (
        <Panel className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <CourseStatus status={course.status} />
            <span className="text-sm text-slate-600">
              {course.category} · {levelLabel[course.level]}
            </span>
          </div>
          <h2 className="text-2xl font-bold break-words">{course.title}</h2>
          <p className="whitespace-pre-wrap break-words">
            {course.description || 'Chưa có mô tả.'}
          </p>
          <p>
            Giảng viên: {course.instructor.displayName} · {course.chapterCount} chương
          </p>
          <p className="font-semibold text-green-700">Miễn phí</p>
          {owner ? (
            <CourseLink to={`/instructor/courses/${course.id}/edit`}>Quản lý khóa học</CourseLink>
          ) : auth.status === 'unauthenticated' && course.status === 'PUBLISHED' ? (
            <LinkToLogin returnTo={`${location.pathname}${returnSearch}`} />
          ) : learner ? (
            <>
              <QueryState
                pending={membership.isPending}
                error={membership.error}
                retry={() => {
                  void membership.refetch()
                }}
              />
              {membership.data && !membership.error ? (
                <CourseLink to={`/app/enrollments/${course.id}`}>Vào học</CourseLink>
              ) : (
                membership.isSuccess &&
                course.status === 'PUBLISHED' && (
                  <Button
                    busy={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({
                        path: `/courses/${course.id}/enroll`,
                        method: 'POST',
                        schema: membershipSchema,
                        after: () => navigate(`/app/enrollments/${course.id}`),
                      })
                    }
                  >
                    Ghi danh miễn phí
                  </Button>
                )
              )}
              {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
            </>
          ) : null}
        </Panel>
      )}
    </div>
  )
}
function LinkToLogin({ returnTo }: { returnTo: string }) {
  const navigate = useNavigate()
  return (
    <Button onClick={() => navigate('/login', { state: { returnTo } })}>
      Đăng nhập để ghi danh
    </Button>
  )
}
