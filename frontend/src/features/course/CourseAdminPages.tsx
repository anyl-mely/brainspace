import { useState } from 'react'
import { ApiError } from '../../lib/api/api-error'
import { useParams } from 'react-router'
import {
  PageHeader,
  Panel,
  Alert,
  Button,
  EmptyState,
  TextArea,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  auditSchema,
  buildCourseQuery,
  courseStatusLabel,
  managedListSchema,
  managedSchema,
  outlineSchema,
  lessonDetailSchema,
} from './course-data'
import { courseError, useCourseCommand, useCourseQuery } from './course-hooks'
import {
  CourseFilters,
  CourseLink,
  CourseStatus,
  CourseTable,
  Pages,
  QueryState,
} from './CourseShared'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
export function CourseModerationPage() {
  const [filters, setFilters] = useState<Record<string, string>>({ status: 'PENDING' })
  const [page, setPage] = useState(1)
  const query = useCourseQuery(
    `/admin/courses?${buildCourseQuery(page, filters)}`,
    managedListSchema,
  )
  return (
    <div className="space-y-5">
      <PageHeader
        title="Kiểm duyệt khóa học"
        description="Xem xét nội dung và quyết định xuất bản khóa học."
      />
      <div className="flex flex-wrap gap-2">
        <CourseLink to="/admin/audit-logs?scope=courses">Nhật ký quản trị</CourseLink>
      </div>
      <CourseFilters
        statuses
        defaultStatus="PENDING"
        onApply={(v) => {
          setFilters(v)
          setPage(1)
        }}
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
              actions={(row) => (
                <CourseLink to={`/admin/courses/${row.id}`}>
                  {row.status === 'PENDING' ? 'Kiểm duyệt' : 'Xem chi tiết'}
                </CourseLink>
              )}
            />
            <Pages data={query.data.pagination} setPage={setPage} busy={query.isFetching} />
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
function CourseReview({ courseId }: { courseId: string }) {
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
  const [decision, setDecision] = useState<'PUBLISHED' | 'REJECTED' | 'ARCHIVED' | 'DRAFT' | null>(
    null,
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
  function choose(target: 'PUBLISHED' | 'REJECTED' | 'ARCHIVED' | 'DRAFT') {
    if ((target === 'PUBLISHED' || target === 'REJECTED') && !reviewReady) return
    if (reason.trim() && reason.trim().length <= 1000) {
      mutation.reset()
      setDecision(target)
    }
  }
  return (
    <div className="space-y-5">
      <CourseLink to="/admin/courses">← Kiểm duyệt khóa học</CourseLink>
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
            <p>
              Giảng viên: {query.data.instructor.displayName} · {query.data.category}
            </p>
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
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
                <div
                  className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"
                  aria-label="Nội dung bài học được chọn"
                >
                  {lessonId &&
                  outline.data.chapters.some((ch) => ch.lessons.some((l) => l.id === lessonId)) ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                        <h3 className="font-semibold">Xem trước bài học</h3>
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
          {query.data.status === 'PENDING' && (
            <Panel className="space-y-3">
              <h2 className="font-semibold">Quyết định kiểm duyệt</h2>
              {(reviewChanged || reviewConflict) && (
                <Alert tone="error">
                  Phiên bản khóa học đã thay đổi. Hãy tải lại và kiểm tra nội dung trước khi quyết
                  định.
                </Alert>
              )}
              <Button
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => window.location.reload()}
              >
                Tải lại bản kiểm duyệt
              </Button>
              <label className="block text-sm font-medium">
                Lý do (bắt buộc)
                <TextArea
                  rows={4}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nhập nhận xét hoặc lý do quyết định…"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  className="min-w-28"
                  disabled={
                    !reason.trim() || !outline.data?.total || !reviewReady || mutation.isPending
                  }
                  onClick={() => choose('PUBLISHED')}
                >
                  Phê duyệt
                </Button>
                <Button
                  variant="danger"
                  className="min-w-28"
                  disabled={!reason.trim() || !reviewReady || mutation.isPending}
                  onClick={() => choose('REJECTED')}
                >
                  Từ chối
                </Button>
                <Button
                  variant="secondary"
                  className="min-w-28"
                  disabled={!reason.trim()}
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
              <label className="block text-sm font-medium">
                Lý do (bắt buộc)
                <TextArea
                  rows={3}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nhập lý do lưu trữ khóa học..."
                />
              </label>
              <Button
                variant="secondary"
                className="min-w-28"
                disabled={!reason.trim()}
                onClick={() => choose('ARCHIVED')}
              >
                Lưu trữ khóa học
              </Button>
            </Panel>
          )}
          {query.data.status === 'ARCHIVED' && (
            <Panel className="space-y-3">
              <h2 className="font-semibold">Khôi phục khóa học</h2>
              <label className="block text-sm font-medium">
                Lý do (bắt buộc)
                <TextArea
                  rows={3}
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Nhập lý do khôi phục..."
                />
              </label>
              <Button disabled={!reason.trim()} onClick={() => choose('DRAFT')}>
                Khôi phục về bản nháp
              </Button>
            </Panel>
          )}
          {mutation.isSuccess && <Alert tone="success">Đã ghi nhận quyết định kiểm duyệt.</Alert>}
        </>
      )}
      {decision && (
        <ConfirmationDialog
          title={
            decision === 'PUBLISHED'
              ? 'Phê duyệt và xuất bản?'
              : decision === 'REJECTED'
                ? 'Từ chối khóa học?'
                : decision === 'ARCHIVED'
                  ? 'Lưu trữ khóa học?'
                  : 'Khôi phục về bản nháp?'
          }
          danger={decision === 'REJECTED' || decision === 'ARCHIVED'}
          busy={mutation.isPending}
          error={
            reviewChanged && (decision === 'PUBLISHED' || decision === 'REJECTED')
              ? 'Phiên bản đã thay đổi. Hủy và tải lại bản kiểm duyệt.'
              : mutation.error
                ? courseError(mutation.error)
                : ''
          }
          onCancel={() => setDecision(null)}
          onConfirm={() => {
            const moderation = decision === 'PUBLISHED' || decision === 'REJECTED'
            if (mutation.isPending || (moderation && (!reviewReady || reviewRevision === null)))
              return
            const path = moderation
              ? `/admin/courses/${courseId}/status`
              : `/admin/courses/${courseId}/${decision === 'ARCHIVED' ? 'archive' : 'restore'}`
            mutation.mutate(
              {
                path,
                method: moderation ? 'PATCH' : 'POST',
                json: moderation
                  ? { status: decision, reason: reason.trim(), expectedUpdatedAt: reviewRevision }
                  : { reason: reason.trim() },
                schema: managedSchema,
              },
              {
                onSuccess: () => {
                  setDecision(null)
                  setReason('')
                },
              },
            )
          }}
        >
          <p>{query.data?.title}</p>
          <p className="whitespace-pre-wrap">Lý do: {reason}</p>
          <p>Thao tác thành công sẽ được ghi vào Nhật ký quản trị.</p>
        </ConfirmationDialog>
      )}
    </div>
  )
}
export function CourseAuditPage() {
  const [page, setPage] = useState(1)
  const query = useCourseQuery(`/admin/course-audit-logs?${buildCourseQuery(page)}`, auditSchema)
  return (
    <div className="space-y-5">
      <CourseLink to="/admin/courses">← Kiểm duyệt khóa học</CourseLink>
      <PageHeader
        title="Nhật ký kiểm duyệt khóa học"
        description="Lịch sử quyết định kiểm duyệt thành công. Nhật ký tài khoản được giữ riêng."
      />
      <CourseLink to="/admin/audit-logs?scope=courses">Nhật ký quản trị</CourseLink>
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
            {!query.data.items.length ? (
              <EmptyState title="Chưa có quyết định kiểm duyệt nào." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px] text-sm">
                  <caption className="sr-only">Lịch sử kiểm duyệt khóa học</caption>
                  <thead className="bg-slate-50">
                    <tr>
                      {['Khóa học', 'Người thực hiện (ID)', 'Trạng thái', 'Lý do', 'Thời gian'].map(
                        (label, i) => (
                          <th
                            key={label}
                            scope="col"
                            className={`p-3 ${i === 0 || i === 1 || i === 3 ? 'text-left' : 'text-center'}`}
                          >
                            {label}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 align-middle">
                        <td className="p-3 text-left break-words max-w-48">
                          {row.courseTitle}
                          <p className="break-all text-xs text-slate-500">{row.courseId}</p>
                        </td>
                        <td className="p-3 break-all max-w-40">
                          <p className="font-medium">
                            {row.actorDisplayName ?? 'Tài khoản không còn tồn tại'}
                          </p>
                          <p className="text-xs text-slate-500">
                            {row.actorRole} · {row.actorId}
                          </p>
                        </td>
                        <td className="p-3 text-center">
                          <span className="text-xs text-slate-600">
                            {courseStatusLabel[row.beforeStatus]} →
                          </span>
                          <CourseStatus status={row.afterStatus} />
                        </td>
                        <td className="p-3 max-w-60 whitespace-pre-wrap break-words">
                          {row.reason}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          {new Date(row.createdAt).toLocaleString('vi-VN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pages data={query.data.pagination} setPage={setPage} busy={query.isFetching} />
          </>
        )}
      </Panel>
    </div>
  )
}
