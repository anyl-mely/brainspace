import { ApiError } from '../../lib/api/api-error'
import { Curriculum } from './Curriculum'
import { useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router'
import { PageHeader, Panel, EmptyState, Alert, Button } from '../../components/ui/primitives'
import { useAuth } from '../auth/auth.context'
import {
  buildCourseQuery,
  enrollmentSchema,
  learningLabels,
  learningStatus,
  pageOf,
  outlineSchema,
  lessonDetailSchema,
  type Outline,
} from './course-data'
import { accessFailure, useLearningProgress } from './learning-progress'
import { useCourseQuery } from './course-hooks'
import { CourseLink, CourseStatus, Pages, QueryState } from './CourseShared'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
const listSchema = pageOf(enrollmentSchema)
export function EnrollmentsPage() {
  const auth = useAuth()
  const [page, setPage] = useState(1)
  const query = useCourseQuery(
    `/enrollments/me?${buildCourseQuery(page)}`,
    listSchema,
    'private',
    true,
    true,
  )
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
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
              {query.data.items.map((row) => {
                const status = learningStatus(row)
                const { label, action } = learningLabels[status]
                return (
                  <Panel key={row.id} className="min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          status === 'COMPLETED'
                            ? 'text-sm font-semibold text-green-800'
                            : 'text-sm font-semibold text-slate-700'
                        }
                      >
                        {label}
                      </span>
                      <CourseStatus status={row.course.status} />
                    </div>
                    <h2 className="text-xl font-semibold break-words">{row.course.title}</h2>
                    <p className="text-sm text-slate-600">
                      Giảng viên: {row.course.instructor.displayName}
                    </p>
                    {action ? (
                      <>
                        <Progress
                          completed={row.completed}
                          total={row.total}
                          value={row.progress}
                        />
                        <CourseLink to={`/app/enrollments/${row.course.id}`}>{action}</CourseLink>
                      </>
                    ) : status === 'EMPTY' ? (
                      <Alert>Nội dung sẽ hiển thị khi có bài học.</Alert>
                    ) : (
                      <Alert>
                        Bạn chưa thể vào học lúc này. Kết quả học trước đó được bảo toàn.
                      </Alert>
                    )}
                  </Panel>
                )
              })}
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
      <div className="flex flex-wrap justify-between gap-1 text-sm">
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
  const auth = useAuth()
  const { courseId = '', lessonId } = useParams()
  return (
    <LearningWorkspace
      key={[auth.user?.id, auth.user?.role, courseId].join(':')}
      courseId={courseId.toLowerCase()}
      lessonId={lessonId?.toLowerCase()}
    />
  )
}

function LearningWorkspace({
  courseId,
  lessonId,
}: {
  courseId: string
  lessonId: string | undefined
}) {
  const outline = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}/content`,
    outlineSchema,
    'private',
    true,
    true,
  )
  const course =
    outline.data?.id === courseId &&
    !outline.isPaused &&
    (outline.isFetchedAfterMount || !outline.isFetching)
      ? outline.data
      : undefined
  const lessons = course?.chapters.flatMap((ch) => ch.lessons) ?? []
  const root = `/app/enrollments/${encodeURIComponent(courseId)}`
  if (course && !outline.error && !outline.isFetching && !lessonId) {
    const completed = new Set(course.completedIds)
    const initial = lessons.find((item) => !completed.has(item.id)) ?? lessons[0]
    if (initial) return <Navigate replace to={root + '/lessons/' + initial.id} />
  }
  const index = lessons.findIndex((item) => item.id === lessonId)
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <CourseLink to="/app/enrollments">← Khóa học của tôi</CourseLink>
      <PageHeader title="Không gian học khóa học" />
      {outline.isPaused ? (
        <SyncPaused
          retry={() => {
            void outline.refetch()
          }}
        />
      ) : accessFailure(outline.error) ? (
        <AccessMessage
          error={outline.error}
          retry={() => {
            void outline.refetch()
          }}
        />
      ) : (
        <>
          {outline.data && outline.error && (
            <Alert tone="error">Chưa thể xác nhận tiến độ. Hãy thử đồng bộ lại.</Alert>
          )}
          <QueryState
            pending={outline.isPending || (!course && outline.isFetching)}
            error={outline.error}
            retry={() => {
              void outline.refetch()
            }}
          />
        </>
      )}
      {outline.isSuccess && outline.data.id !== courseId && (
        <Alert tone="error">Không thể xác nhận khóa học.</Alert>
      )}
      {course && !outline.error && (
        <>
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="min-w-0 text-lg font-semibold">{course.title}</h2>
              <CourseStatus status={course.status} />
            </div>
            <Progress
              completed={course.completedIds.length}
              total={course.total}
              value={course.progress}
            />
          </Panel>
          {!lessons.length ? (
            <EmptyState
              title="Chưa có bài học."
              description="Bạn có thể quay lại khóa học này sau."
            />
          ) : (
            lessonId &&
            (index < 0 ? (
              <EmptyState
                title="Bài học không thuộc khóa học này."
                description="Bài có thể đã được chuyển hoặc xóa."
                action={<CourseLink to={root}>Mở khóa học</CourseLink>}
              />
            ) : (
              <LessonReader
                outline={course}
                lessons={lessons}
                index={index}
                checking={outline.isFetching}
                refresh={() => {
                  void outline.refetch()
                }}
              />
            ))
          )}
        </>
      )}
    </div>
  )
}

function SyncPaused({ retry }: { retry: () => void }) {
  return (
    <Alert tone="error">
      Chưa thể xác nhận tiến độ. Hãy kết nối lại mạng.{' '}
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </Alert>
  )
}

function AccessMessage({
  error,
  retry,
  lesson = false,
}: {
  error: unknown
  retry: () => void
  lesson?: boolean
}) {
  return (
    <Alert tone="error">
      {error instanceof ApiError && error.status === 401
        ? 'Phiên đăng nhập không còn hợp lệ.'
        : lesson
          ? 'Bài học không còn khả dụng hoặc bạn không có quyền xem.'
          : 'Khóa học không còn khả dụng hoặc bạn không có quyền học.'}{' '}
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </Alert>
  )
}

type Lessons = Outline['chapters'][number]['lessons']
function LessonReader({
  outline,
  lessons,
  index,
  checking,
  refresh,
}: {
  outline: Outline
  lessons: Lessons
  index: number
  checking: boolean
  refresh: () => void
}) {
  const navigate = useNavigate()
  const selected = lessons[index]!
  const heading = useRef<HTMLHeadingElement>(null)
  const requestedFocus = useRef<string | null>(null)
  function focusContent() {
    const node = heading.current
    if (!node) return
    node.focus({ preventScroll: true })
    const rect = node.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) node.scrollIntoView?.({ block: 'start' })
  }
  function choose(id: string) {
    if (id === selected.id) {
      requestAnimationFrame(focusContent)
      return
    }
    requestedFocus.current = id
    void navigate(`/app/enrollments/${outline.id}/lessons/${id}`)
  }
  useLayoutEffect(() => {
    if (requestedFocus.current === selected.id) {
      requestedFocus.current = null
      focusContent()
    }
  }, [selected.id])

  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(14rem,1fr)_minmax(0,2.4fr)]">
      <Curriculum outline={outline} current={selected.id} onSelect={choose} />
      <Panel className="min-w-0">
        <p className="text-sm font-medium text-indigo-700">
          Bài {index + 1} / {lessons.length}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-4 text-xl font-bold focus-visible:outline-indigo-600"
        >
          {selected.title}
        </h2>
        <LessonContent
          key={selected.id}
          outline={outline}
          lessonId={selected.id}
          checking={checking}
          refresh={refresh}
        />
        <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4">
          <Button
            variant="secondary"
            disabled={index === 0}
            onClick={() => choose(lessons[index - 1]!.id)}
          >
            Bài trước
          </Button>
          <Button
            variant="secondary"
            disabled={index === lessons.length - 1}
            onClick={() => choose(lessons[index + 1]!.id)}
          >
            Bài tiếp theo
          </Button>
        </div>
      </Panel>
    </div>
  )
}

function LessonContent({
  outline,
  lessonId,
  checking,
  refresh,
}: {
  outline: Outline
  lessonId: string
  checking: boolean
  refresh: () => void
}) {
  const lesson = useCourseQuery('/lessons/' + lessonId, lessonDetailSchema, 'private', true, true)
  const progress = useLearningProgress(outline.id, lessonId, lesson.error)
  const data = lesson.data
  function retry() {
    refresh()
    void lesson.refetch()
  }
  if (lesson.isPaused) return <SyncPaused retry={retry} />
  if (accessFailure(lesson.error))
    return <AccessMessage lesson error={lesson.error} retry={retry} />
  if (lesson.error || !lesson.isFetchedAfterMount || !data)
    return (
      <>
        {lesson.error && progress.requested !== undefined && (
          <Alert tone="error">Chưa thể xác nhận tiến độ. Hãy thử đồng bộ lại.</Alert>
        )}
        <QueryState
          pending={lesson.isFetching || lesson.isPending}
          error={lesson.error}
          retry={retry}
        />
      </>
    )
  if (data.courseId !== outline.id || data.id !== lessonId)
    return <AccessMessage lesson error={null} retry={retry} />
  const updating = progress.locked || checking || lesson.isFetching
  const consistent = data.completed === outline.completedIds.includes(lessonId)
  const finished =
    data.canComplete &&
    learningStatus({
      available: true,
      completed: outline.completedIds.length,
      total: outline.total,
    }) === 'COMPLETED'
  return (
    <>
      <CourseMarkdown source={data.markdown} />
      <LessonVideo url={data.videoUrl} />
      {!updating && !consistent && (
        <Alert tone="error">
          Chưa thể xác nhận tiến độ.{' '}
          <Button variant="secondary" onClick={retry}>
            Thử lại
          </Button>
        </Alert>
      )}
      {!updating && consistent && finished && (
        <Alert tone="success">
          <p className="font-semibold">Bạn đã hoàn thành khóa học!</p>
          <p className="mb-2">Bạn có thể xem lại bất kỳ bài học nào trong danh sách.</p>
          <CourseLink to="/app/enrollments">Về Khóa học của tôi</CourseLink>
        </Alert>
      )}
      {!updating &&
        consistent &&
        progress.settled &&
        (!finished || data.completed !== progress.requested) &&
        (data.completed !== progress.requested ? (
          <Alert tone="error">Thay đổi chưa được ghi nhận. Bạn có thể thử lại.</Alert>
        ) : (
          <Alert tone="success">
            {progress.error ? 'Đã đồng bộ lại tiến độ. ' : ''}
            {data.completed ? 'Đã hoàn thành bài học.' : 'Đã hoàn tác hoàn thành.'}
          </Alert>
        ))}
      {data.canComplete && (
        <div>
          <Button
            variant={data.completed ? 'secondary' : 'primary'}
            className="max-w-full"
            busy={progress.busy}
            disabled={updating || !consistent}
            onClick={() => progress.save(!data.completed)}
          >
            {data.completed ? 'Hoàn tác hoàn thành' : 'Đánh dấu hoàn thành'}
          </Button>
        </div>
      )}
    </>
  )
}
