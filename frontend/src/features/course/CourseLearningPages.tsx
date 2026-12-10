import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { PageHeader, Panel, EmptyState, Alert, Button } from '../../components/ui/primitives'
import { useAuth } from '../auth/auth.context'
import {
  buildCourseQuery,
  enrollmentSchema,
  pageOf,
  outlineSchema,
  lessonDetailSchema,
  progressSchema,
} from './course-data'
import { courseError, useCourseCommand, useCourseQuery } from './course-hooks'
import { CourseLink, CourseStatus, Pages, QueryState } from './CourseShared'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
const listSchema = pageOf(enrollmentSchema)
export function EnrollmentsPage() {
  const auth = useAuth()
  const [page, setPage] = useState(1)
  const query = useCourseQuery(`/enrollments/me?${buildCourseQuery(page)}`, listSchema)
  return (
    <div className="space-y-5">
      <PageHeader
        title="Khóa học của tôi"
        description="Tiếp tục học tập và theo dõi tiến độ từng khóa học."
      />
      <CourseLink to={`/courses${auth.user?.role === 'INSTRUCTOR' ? '?workspace=learning' : ''}`}>
        Khám phá khóa học
      </CourseLink>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {query.data && !query.error && (
        <>
          {!query.data.items.length ? (
            <EmptyState
              title="Bạn chưa ghi danh khóa học nào."
              description="Khám phá danh mục và chọn một khóa học phù hợp."
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {query.data.items.map((row) => (
                <Panel key={row.id} className="space-y-3">
                  <CourseStatus status={row.course.status} />
                  <h2 className="text-xl font-semibold break-words">{row.course.title}</h2>
                  <p className="text-sm text-slate-600">
                    Giảng viên: {row.course.instructor.displayName}
                  </p>
                  {row.available ? (
                    <>
                      <Progress completed={row.completed} total={row.total} value={row.progress} />
                      <CourseLink to={`/app/enrollments/${row.course.id}`}>Tiếp tục học</CourseLink>
                    </>
                  ) : (
                    <Alert>
                      Khóa học đang tạm ẩn để chỉnh sửa và kiểm duyệt lại. Kết quả học trước đó được
                      bảo toàn.
                    </Alert>
                  )}
                </Panel>
              ))}
            </div>
          )}
          <Pages data={query.data.pagination} setPage={setPage} busy={query.isFetching} />
        </>
      )}
    </div>
  )
}
function Progress({
  completed,
  total,
  value,
}: {
  completed: number
  total: number
  value: number
}) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span>
          {completed}/{total} bài đã hoàn thành
        </span>
        <span className="font-semibold tabular-nums">{value}%</span>
      </div>
      <progress
        className="h-2 w-full accent-indigo-600"
        value={value}
        max={100}
        aria-label="Tiến độ học tập"
      />
    </div>
  )
}
export function LearnCoursePage() {
  const { courseId = '', lessonId } = useParams()
  const navigate = useNavigate()
  const outline = useCourseQuery(`/courses/${encodeURIComponent(courseId)}/content`, outlineSchema)
  const lessons = outline.data?.chapters.flatMap((ch) => ch.lessons) ?? []
  const selected = lessonId
    ? lessons.find((l) => l.id === lessonId)
    : (lessons.find((l) => !outline.data?.completedIds.includes(l.id)) ?? lessons[0])
  const lesson = useCourseQuery(
    `/lessons/${selected?.id ?? ''}`,
    lessonDetailSchema,
    'private',
    !!selected && !!outline.data && !outline.error,
  )
  const mutation = useCourseCommand()
  const data = lesson.data?.courseId === courseId ? lesson.data : undefined
  const index = lessons.findIndex((l) => l.id === selected?.id)
  return (
    <div className="space-y-5">
      <CourseLink to="/app/enrollments">← Khóa học của tôi</CourseLink>
      <PageHeader title="Không gian học khóa học" />
      <QueryState
        pending={outline.isPending}
        error={outline.error}
        retry={() => {
          void outline.refetch()
        }}
      />
      {outline.data && !outline.error && (
        <>
          <Panel className="space-y-3">
            <h2 className="text-xl font-bold break-words">{outline.data.title}</h2>
            <CourseStatus status={outline.data.status} />
            <Progress
              completed={outline.data.completedIds.length}
              total={outline.data.total}
              value={outline.data.progress}
            />
          </Panel>
          <div className="grid gap-4 xl:grid-cols-[minmax(220px,1fr)_minmax(0,2fr)]">
            <Panel className="space-y-3">
              <h2 className="font-semibold">Nội dung khóa học</h2>
              {outline.data.chapters.map((ch) => (
                <section key={ch.id}>
                  <h3 className="text-sm font-semibold">{ch.title}</h3>
                  <ul className="mt-1 space-y-1">
                    {ch.lessons.map((l) => (
                      <li key={l.id}>
                        <button
                          type="button"
                          aria-current={selected?.id === l.id ? 'page' : undefined}
                          className={`w-full rounded-lg p-2 text-left text-sm ${selected?.id === l.id ? 'bg-indigo-50 font-semibold text-indigo-700' : 'hover:bg-slate-50'}`}
                          onClick={() => navigate(`/app/enrollments/${courseId}/lessons/${l.id}`)}
                        >
                          {outline.data?.completedIds.includes(l.id) ? '✓ ' : '○ '}
                          {l.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </Panel>
            <Panel className="min-w-0 space-y-4">
              {!selected ? (
                <EmptyState
                  title={lessonId ? 'Bài học không thuộc khóa học này.' : 'Chưa có bài học.'}
                />
              ) : (
                <>
                  <QueryState
                    pending={lesson.isPending}
                    error={lesson.error}
                    retry={() => {
                      void lesson.refetch()
                    }}
                  />
                  {data && !lesson.error && (
                    <>
                      <h2 className="text-xl font-bold break-words">{data.title}</h2>
                      <CourseMarkdown source={data.markdown} />
                      <LessonVideo url={data.videoUrl} />
                      {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
                      <div className="flex flex-wrap items-center gap-2">
                        {data.canComplete && (
                          <Button
                            variant={data.completed ? 'secondary' : 'primary'}
                            busy={mutation.isPending}
                            onClick={() =>
                              mutation.mutate({
                                path: `/lessons/${data.id}/progress`,
                                method: 'PATCH',
                                json: { completed: !data.completed },
                                schema: progressSchema,
                              })
                            }
                          >
                            {data.completed ? 'Hoàn tác hoàn thành' : 'Đánh dấu hoàn thành'}
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          disabled={index <= 0}
                          onClick={() => {
                            const previous = lessons[index - 1]
                            if (previous)
                              navigate(`/app/enrollments/${courseId}/lessons/${previous.id}`)
                          }}
                        >
                          Bài trước
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={index >= lessons.length - 1}
                          onClick={() => {
                            const next = lessons[index + 1]
                            if (next) navigate(`/app/enrollments/${courseId}/lessons/${next.id}`)
                          }}
                        >
                          Bài tiếp theo
                        </Button>
                      </div>
                    </>
                  )}
                </>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
