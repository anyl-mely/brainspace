import { useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../../lib/api/api-error'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import {
  PageHeader,
  Panel,
  Alert,
  Button,
  EmptyState,
  TextArea,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { cx, secondaryLinkClass, strongFieldBorders } from '../../components/ui/styles'
import { readAdminPage } from '../account/admin-data'
import {
  buildCourseQuery,
  courseStatusLabel,
  courseStatusSchema,
  levelSchema,
  managedListSchema,
  managedSchema,
  outlineSchema,
  lessonDetailSchema,
  type ManagedCourse,
} from './course-data'
import { courseError, useCourseCommand, useCourseQuery } from './course-hooks'
import { CourseFilters, CourseStatus, CourseTable, Pages, QueryState } from './CourseShared'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
export function CourseModerationPage() {
  const [params, setParams] = useSearchParams()
  const level = levelSchema.safeParse(params.get('level'))
  const status = courseStatusSchema.safeParse(params.get('status'))
  const filters = {
    search: (params.get('search') ?? '').trim().slice(0, 150),
    category: (params.get('category') ?? '').trim().slice(0, 80),
    level: level.success ? level.data : '',
    status: status.success ? status.data : 'PENDING',
  }
  const page = readAdminPage(params.get('page'), 1000)
  function navigate(nextFilters: Record<string, string>, nextPage = 1) {
    const next = new URLSearchParams(buildCourseQuery(nextPage, nextFilters))
    next.delete('limit')
    if (nextPage === 1) next.delete('page')
    if (next.get('status') === 'PENDING') next.delete('status')
    if (next.toString() !== params.toString()) setParams(next)
  }
  const query = useCourseQuery(
    `/admin/courses?${buildCourseQuery(page, filters)}`,
    managedListSchema,
  )
  return (
    <div className={cx('space-y-5', strongFieldBorders)}>
      <PageHeader
        title="Kiểm duyệt khóa học"
        description="Xem xét nội dung và quyết định xuất bản khóa học."
      />
      <div className="flex flex-wrap gap-2">
        <Link className={secondaryLinkClass} to="/admin/audit-logs?scope=courses">
          Nhật ký quản trị
        </Link>
      </div>
      <CourseFilters
        statuses
        defaultStatus="PENDING"
        appliedFilters={filters}
        onApply={(value) => navigate(value)}
      />
      <Panel>
        <QueryState
          pending={query.isPending}
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
        {query.data && !query.error && (
          <>
            <CourseTable
              items={query.data.items}
              scrollLabel="Bảng khóa học kiểm duyệt"
              emptyState={
                <EmptyState
                  title={
                    filters.status === 'PENDING'
                      ? 'Không có khóa học chờ duyệt phù hợp.'
                      : 'Không có khóa học phù hợp.'
                  }
                  description="Thử thay đổi bộ lọc hoặc quay lại trang trước."
                />
              }
              actions={(row) => (
                <Link
                  className={secondaryLinkClass}
                  to={`/admin/courses/${row.id}`}
                  state={{ moderationSearch: params.toString() }}
                  aria-label={`${row.status === 'PENDING' ? 'Kiểm duyệt' : 'Xem chi tiết'}: ${row.title}`}
                >
                  {row.status === 'PENDING' ? 'Kiểm duyệt' : 'Xem chi tiết'}
                </Link>
              )}
            />
            <Pages
              data={query.data.pagination}
              setPage={(nextPage) => navigate(filters, nextPage)}
              busy={query.isFetching}
              maxPage={1000}
            />
          </>
        )}
      </Panel>
    </div>
  )
}
export function CourseReviewPage() {
  const { courseId = '' } = useParams()
  return <CourseReview key={courseId} courseId={courseId} />
}

type Decision = 'PUBLISHED' | 'REJECTED' | 'ARCHIVED' | 'DRAFT'
type ReviewAction = Pick<ManagedCourse, 'status' | 'updatedAt' | 'title'> & {
  target: Decision
  reason: string
}
const decisionLabels = {
  PUBLISHED: 'Phê duyệt và xuất bản',
  REJECTED: 'Từ chối khóa học',
  ARCHIVED: 'Lưu trữ khóa học',
  DRAFT: 'Khôi phục về bản nháp',
} satisfies Record<Decision, string>
const reasonLimit = 1000
const revisionChanged = 'Phiên bản khóa học đã thay đổi. Hủy và tải lại để xem dữ liệu mới.'

function validReason(value: string) {
  const trimmed = value.trim()
  return !!trimmed && trimmed.length <= reasonLimit && !trimmed.includes('\u0000')
}

function sameRevision(course: ManagedCourse | undefined, action: ReviewAction) {
  return course?.status === action.status && course.updatedAt === action.updatedAt
}

function DecisionReason({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const input = useId()
  const hint = `${input}-hint`
  const invalid = value.length > 0 && !validReason(value)
  return (
    <div className="text-sm font-medium">
      <label htmlFor={input}>Lý do (bắt buộc)</label>
      <TextArea
        id={input}
        rows={3}
        required
        maxLength={reasonLimit}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={hint}
        onChange={(e) => onChange(e.target.value)}
      />
      <span
        id={hint}
        className={cx('mt-1 block text-xs', invalid ? 'text-red-800' : 'text-slate-600')}
      >
        {invalid
          ? 'Nhập lý do hợp lệ từ 1 đến 1.000 ký tự, không tính khoảng trắng ở hai đầu.'
          : 'Nhập từ 1 đến 1.000 ký tự. Lý do được ghi vào nhật ký.'}{' '}
        <span className="tabular-nums">
          {value.length}/{reasonLimit.toLocaleString('vi-VN')}
        </span>
      </span>
    </div>
  )
}

function decisionImpact(action: ReviewAction) {
  if (action.target === 'DRAFT')
    return 'Khóa học trở về bản nháp và cần được duyệt lại trước khi xuất bản. Ghi danh và tiến độ hiện có được giữ.'
  if (action.target === 'ARCHIVED')
    return action.status === 'PUBLISHED'
      ? 'Khóa học sẽ ẩn khỏi danh mục và dừng ghi danh mới. Học viên đã ghi danh vẫn được truy cập. Ghi danh và tiến độ được giữ.'
      : 'Khóa học rời hàng đợi kiểm duyệt. Học viên không được truy cập nội dung chưa duyệt. Ghi danh và tiến độ được giữ.'
  if (action.target === 'REJECTED')
    return 'Khóa học không được xuất bản. Giảng viên có thể chỉnh sửa và gửi duyệt lại.'
  return 'Khóa học được xuất bản và xuất hiện trong danh mục.'
}
function CourseReview({ courseId }: { courseId: string }) {
  const { state } = useLocation()
  const moderationSearch = typeof state?.moderationSearch === 'string' ? state.moderationSearch : ''
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const backLink = useRef<HTMLAnchorElement>(null)
  const previewId = useId()
  const query = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}`,
    managedSchema,
    'private',
    true,
    true,
  )
  const outline = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}/content`,
    outlineSchema,
    'private',
    !!query.data && !query.isFetching && !query.error && query.data.status !== 'DRAFT',
    true,
  )
  const [lessonId, setLessonId] = useState('')
  const [reason, setReason] = useState('')
  const [reviewRevision, setReviewRevision] = useState<string | null>(null)
  if (
    reviewRevision === null &&
    query.data?.status === 'PENDING' &&
    !!query.data.updatedAt &&
    !query.isFetching &&
    !query.error
  ) {
    setReviewRevision(query.data.updatedAt)
  }
  const reviewChanged = reviewRevision !== null && query.data?.updatedAt !== reviewRevision
  const [decision, setDecision] = useState<ReviewAction | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const pendingCheck = useRef<symbol | null>(null)
  useEffect(
    () => () => {
      pendingCheck.current = null
    },
    [],
  )
  const mutation = useCourseCommand()
  const lesson = useCourseQuery(
    `/lessons/${encodeURIComponent(lessonId)}`,
    lessonDetailSchema,
    'private',
    !!lessonId && !!outline.data?.chapters.some((ch) => ch.lessons.some((l) => l.id === lessonId)),
    true,
  )
  const reviewConflict = mutation.error instanceof ApiError && mutation.error.status === 409
  const reviewReady =
    !reviewConflict &&
    reviewRevision !== null &&
    query.data?.status === 'PENDING' &&
    !reviewChanged &&
    !query.isFetching &&
    !query.error &&
    !outline.isFetching &&
    !outline.error &&
    outline.data?.status === 'PENDING' &&
    (!lessonId || (!!lesson.data && !lesson.isFetching && !lesson.error))
  const trimmedReason = reason.trim()
  const reasonValid = validReason(reason)
  const metadataReady = !!query.data && !query.isFetching && !query.error
  const lifecycleReady =
    metadataReady && !mutation.isPending && !checking && !reviewConflict && !checkError
  const dialogChanged = decision !== null && !!query.data && !sameRevision(query.data, decision)
  const isModeration = decision?.target === 'PUBLISHED' || decision?.target === 'REJECTED'
  const dialogError = dialogChanged
    ? revisionChanged
    : checkError ||
      (mutation.error ? courseError(mutation.error) : query.error ? courseError(query.error) : '')

  function choose(target: Decision) {
    const course = query.data
    if (!course || !metadataReady || !reasonValid || mutation.isPending || checking) return
    if ((target === 'PUBLISHED' || target === 'REJECTED') && !reviewReady) return
    if (target === 'PUBLISHED' && !outline.data?.total) return
    if ((target === 'ARCHIVED' || target === 'DRAFT') && !lifecycleReady) return
    mutation.reset()
    setDecision({
      target,
      reason: trimmedReason,
      status: course.status,
      updatedAt: course.updatedAt,
      title: course.title,
    })
  }

  async function confirm() {
    if (!decision || !metadataReady || dialogError || mutation.isPending || pendingCheck.current)
      return
    if (isModeration && (!reviewReady || (decision.target === 'PUBLISHED' && !outline.data?.total)))
      return
    const action = decision
    if (!isModeration) {
      // Archive/restore accepts only a reason. Check the observed revision before dispatch.
      const attempt = Symbol()
      pendingCheck.current = attempt
      setChecking(true)
      try {
        const latest = await query.refetch()
        if (pendingCheck.current !== attempt) return
        if (latest.error) {
          setCheckError(courseError(latest.error))
          return
        }
        if (!sameRevision(latest.data, action)) {
          setCheckError(revisionChanged)
          return
        }
      } catch (error) {
        if (pendingCheck.current === attempt) setCheckError(courseError(error))
        return
      } finally {
        if (pendingCheck.current === attempt) {
          pendingCheck.current = null
          setChecking(false)
        }
      }
    }
    const path = isModeration
      ? `/admin/courses/${courseId}/status`
      : `/admin/courses/${courseId}/${action.target === 'ARCHIVED' ? 'archive' : 'restore'}`
    mutation.mutate(
      {
        path,
        method: isModeration ? 'PATCH' : 'POST',
        json: isModeration
          ? { status: action.target, reason: action.reason, expectedUpdatedAt: action.updatedAt }
          : { reason: action.reason },
        schema: managedSchema,
      },
      {
        onSuccess: () => {
          setDecision(null)
          setReason('')
          setReviewRevision(null)
        },
      },
    )
  }

  async function refreshReview() {
    const latest = await query.refetch()
    if (latest.error || !latest.data) return
    if (latest.data.status === 'PENDING') {
      const content = await outline.refetch()
      if (content.error || content.data?.status !== 'PENDING') return
    }
    setLessonId('')
    setReviewRevision(latest.data.status === 'PENDING' ? latest.data.updatedAt : null)
    setCheckError('')
    mutation.reset()
  }
  return (
    <div className={cx('space-y-5', strongFieldBorders)}>
      <Link
        ref={backLink}
        className={secondaryLinkClass}
        to={{ pathname: '/admin/courses', search: moderationSearch }}
      >
        Quay lại hàng đợi kiểm duyệt
      </Link>
      <PageHeader title="Chi tiết kiểm duyệt" />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {query.data && !query.error && (
        <>
          <Panel className="space-y-3">
            <CourseStatus status={query.data.status} />
            <h2 className="text-xl font-bold break-words">{query.data.title}</h2>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-slate-600">Giảng viên</dt>
                <dd className="break-words font-medium">{query.data.instructor.displayName}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-600">Danh mục</dt>
                <dd className="break-words font-medium">{query.data.category}</dd>
              </div>
            </dl>
            <p className="whitespace-pre-wrap break-words">{query.data.description}</p>
            {query.data.moderationReason && (
              <Alert>Lý do kiểm duyệt: {query.data.moderationReason}</Alert>
            )}
          </Panel>
          <Panel className="space-y-3">
            <h2 className="font-semibold">Nội dung cần xem xét</h2>
            {query.data.status === 'DRAFT' ? (
              <Alert>Bản nháp chưa gửi kiểm duyệt. Nội dung chỉ dành cho giảng viên sở hữu.</Alert>
            ) : (
              <QueryState
                pending={outline.isPending}
                error={outline.error}
                retry={() => {
                  void outline.refetch()
                }}
              />
            )}
            {query.data.status !== 'DRAFT' && outline.data && !outline.error && (
              <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(16rem,1fr)_minmax(0,1.65fr)]">
                <div className="min-w-0 space-y-3" aria-label="Danh sách chương và bài học">
                  {!outline.data.chapters.length && <EmptyState title="Chưa có chương nào." />}
                  {outline.data.chapters.map((ch) => (
                    <section
                      key={ch.id}
                      className="space-y-2 rounded-xl border border-slate-200 bg-white p-3"
                    >
                      <h3 className="break-words text-sm font-semibold">{ch.title}</h3>
                      {!ch.lessons.length && (
                        <p className="text-xs text-slate-500">Chưa có bài học.</p>
                      )}
                      <ul className="space-y-1">
                        {ch.lessons.map((l, index) => (
                          <li key={l.id}>
                            <button
                              id={`review-lesson-${l.id}`}
                              type="button"
                              aria-pressed={lessonId === l.id}
                              aria-controls={previewId}
                              className={`flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-indigo-600 ${lessonId === l.id ? 'bg-indigo-50 font-semibold text-indigo-800 ring-1 ring-indigo-200' : 'text-slate-800 hover:bg-slate-50'}`}
                              onClick={() =>
                                setLessonId((current) => (current === l.id ? '' : l.id))
                              }
                            >
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs text-slate-600">
                                {index + 1}
                              </span>
                              <span className="min-w-0 break-words">{l.title}</span>
                            </button>
                            {lessonId === l.id && (
                              <Button
                                variant="ghost"
                                className="lg:hidden"
                                onClick={() => previewHeading.current?.focus()}
                              >
                                Đến phần xem trước
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
                <div
                  id={previewId}
                  className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"
                  aria-label="Nội dung bài học được chọn"
                >
                  {lessonId &&
                  outline.data.chapters.some((ch) => ch.lessons.some((l) => l.id === lessonId)) ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                        <h3
                          ref={previewHeading}
                          tabIndex={-1}
                          className="font-semibold focus:outline-2 focus:outline-indigo-600"
                        >
                          Xem trước bài học
                        </h3>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            document.getElementById(`review-lesson-${lessonId}`)?.focus()
                            setLessonId('')
                          }}
                        >
                          Đóng bài học
                        </Button>
                      </div>
                      <QueryState
                        pending={lesson.isPending}
                        error={lesson.error}
                        retry={() => {
                          void lesson.refetch()
                        }}
                      />
                      {lesson.data &&
                        !lesson.error &&
                        lesson.data.id === lessonId &&
                        lesson.data.courseId === courseId && (
                          <div className="min-w-0 space-y-3 overflow-x-auto">
                            <h4 className="break-words text-lg font-semibold">
                              {lesson.data.title}
                            </h4>
                            <CourseMarkdown source={lesson.data.markdown} />
                            <LessonVideo url={lesson.data.videoUrl} />
                          </div>
                        )}
                    </div>
                  ) : (
                    <EmptyState
                      title="Chọn một bài học"
                      description="Chọn bài học bên trái để xem trước nội dung. Nhấn lại bài học hoặc Đóng bài học để đóng."
                    />
                  )}
                </div>
              </div>
            )}
          </Panel>
          {(query.data.status === 'PENDING' ||
            query.data.status === 'PUBLISHED' ||
            query.data.status === 'ARCHIVED') && (
            <Panel>
              {(reviewChanged || reviewConflict || checkError) && (
                <Alert tone="error">
                  {checkError ||
                    'Phiên bản hoặc trạng thái khóa học có thể đã thay đổi. Tải lại và kiểm tra nội dung trước khi quyết định.'}
                </Alert>
              )}
              <Button
                variant="secondary"
                disabled={mutation.isPending || checking}
                busy={query.isFetching || outline.isFetching}
                onClick={() => void refreshReview()}
              >
                Tải lại bản kiểm duyệt
              </Button>
            </Panel>
          )}
          {query.data.status === 'PENDING' && (
            <Panel className="space-y-3">
              <h2 className="font-semibold">Quyết định kiểm duyệt</h2>
              {!reviewReady && !reviewChanged && !reviewConflict && (
                <p className="text-sm text-slate-600">
                  Để phê duyệt hoặc từ chối, hãy chờ nội dung tải xong và thử tải lại nếu có lỗi.
                </p>
              )}
              {reviewReady && !outline.data?.total && (
                <p className="text-sm text-slate-600">
                  Khóa học cần ít nhất một bài để được phê duyệt.
                </p>
              )}
              <DecisionReason value={reason} onChange={setReason} />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  className="min-w-28"
                  disabled={
                    !reasonValid || !outline.data?.total || !reviewReady || mutation.isPending
                  }
                  onClick={() => choose('PUBLISHED')}
                >
                  Phê duyệt
                </Button>
                <Button
                  variant="danger"
                  className="min-w-28"
                  disabled={!reasonValid || !reviewReady || mutation.isPending}
                  onClick={() => choose('REJECTED')}
                >
                  Từ chối
                </Button>
                <Button
                  variant="warning"
                  className="min-w-28"
                  disabled={!reasonValid || !lifecycleReady}
                  onClick={() => choose('ARCHIVED')}
                >
                  Lưu trữ
                </Button>
              </div>
            </Panel>
          )}
          {query.data.status === 'PUBLISHED' && (
            <Panel className="space-y-3">
              <h2 className="font-semibold">Vòng đời khóa học</h2>
              <DecisionReason value={reason} onChange={setReason} />
              <Button
                variant="warning"
                className="min-w-28"
                disabled={!reasonValid || !lifecycleReady}
                onClick={() => choose('ARCHIVED')}
              >
                Lưu trữ khóa học
              </Button>
            </Panel>
          )}
          {query.data.status === 'ARCHIVED' && (
            <Panel className="space-y-3">
              <h2 className="font-semibold">Khôi phục khóa học</h2>
              <DecisionReason value={reason} onChange={setReason} />
              <Button disabled={!reasonValid || !lifecycleReady} onClick={() => choose('DRAFT')}>
                Khôi phục về bản nháp
              </Button>
            </Panel>
          )}
          {mutation.isSuccess && <Alert tone="success">Đã ghi nhận quyết định kiểm duyệt.</Alert>}
        </>
      )}
      {decision && (
        <ConfirmationDialog
          title={`${decisionLabels[decision.target]}?`}
          confirmLabel={decisionLabels[decision.target]}
          fallbackFocus={backLink}
          tone={
            decision.target === 'ARCHIVED'
              ? 'warning'
              : decision.target === 'REJECTED'
                ? 'destructive'
                : 'primary'
          }
          busy={checking || mutation.isPending}
          confirmDisabled={
            !metadataReady ||
            (isModeration &&
              (!reviewReady || (decision.target === 'PUBLISHED' && !outline.data?.total)))
          }
          error={dialogError}
          onCancel={() => {
            if (dialogChanged && !isModeration) setCheckError(revisionChanged)
            setDecision(null)
          }}
          onConfirm={() => void confirm()}
        >
          <p className="font-semibold text-slate-900">{decision.title}</p>
          <p>
            {courseStatusLabel[decision.status]} → {courseStatusLabel[decision.target]}
          </p>
          <p>{decisionImpact(decision)}</p>
          <p className="whitespace-pre-wrap">Lý do: {decision.reason}</p>
        </ConfirmationDialog>
      )}
    </div>
  )
}
