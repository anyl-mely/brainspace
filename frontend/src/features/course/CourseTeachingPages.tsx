import { useEffect, useRef, useState } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { useAuth } from '../auth/auth.context'
import { MoveLessonDialog, type MoveSelection } from './MoveLessonDialog'
import { useNavigate, useParams } from 'react-router'
import { useCourseDraft } from './course-draft'
import { ApiError } from '../../lib/api/api-error'
import { useCourseNavigation } from './course-navigation'
import { CourseNavigationDialog } from './CourseNavigationDialog'
import {
  PageHeader,
  Panel,
  Alert,
  Button,
  TextInput,
  TextArea,
  EmptyState,
} from '../../components/ui/primitives'
import { ActionMenu, type ActionMenuItem } from '../../components/ui/ActionMenu'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  buildCourseQuery,
  managedListSchema,
  maxLessonsPerChapter,
  managedSchema,
  outlineSchema,
  lessonDetailSchema,
  lessonInputSchema,
  emptyResponse,
  shiftOrder,
  studentsSchema,
  type ManagedCourse,
  type LessonDetail,
  type Outline,
} from './course-data'
import { courseError, useConfirmedCommand, useCourseCommand, useCourseQuery } from './course-hooks'
import {
  CourseFilters,
  CourseLink,
  CourseStatus,
  CourseTable,
  MetadataForm,
  Pages,
  QueryState,
  CommandDialog,
} from './CourseShared'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
import { z } from 'zod'
function canUseCachedData(error: unknown) {
  return !(
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403 || error.status === 404)
  )
}
const chapterInput = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .refine((v) => !v.includes('\u0000')),
})
const chapterResponse = z.object({
  id: z.uuid(),
  title: z.string(),
  sortOrder: z.number(),
  courseId: z.uuid(),
})
const lessonResponse = z.object({
  id: z.uuid(),
  title: z.string(),
  chapterId: z.uuid(),
  sortOrder: z.number(),
  markdown: z.string(),
  videoUrl: z.string().nullable(),
})
export function InstructorCoursesPage() {
  const navigate = useNavigate()
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [page, setPage] = useState(1)
  const query = useCourseQuery(
    `/instructor/courses?${buildCourseQuery(page, filters)}`,
    managedListSchema,
  )
  const controller = useConfirmedCommand()
  function actions(course: ManagedCourse) {
    const items: ActionMenuItem[] = [
      {
        id: 'edit',
        label: course.status === 'DRAFT' ? 'Chỉnh sửa' : 'Xem chi tiết',
        onSelect: () => navigate(`/instructor/courses/${course.id}/edit`),
      },
      {
        id: 'students',
        label: 'Tiến độ học viên',
        onSelect: () => navigate(`/instructor/courses/${course.id}/students`),
      },
    ]
    if (course.status === 'DRAFT' && course.enrollmentCount === 0)
      items.push({
        id: 'delete',
        label: 'Xóa bản nháp',
        tone: 'danger',
        onSelect: () =>
          controller.choose({
            title: 'Xóa khóa học?',
            message: `Xóa vĩnh viễn bản nháp “${course.title}” và nội dung bên trong.`,
            danger: true,
            command: { path: `/courses/${course.id}`, method: 'DELETE', schema: emptyResponse },
          }),
      })
    return (
      <ActionMenu
        label={`Thao tác: ${course.title}`}
        items={items}
        disabled={controller.mutation.isPending}
      />
    )
  }
  return (
    <div className="space-y-5">
      <PageHeader title="Khóa học của tôi" description="Quản lý các khóa học bạn đang giảng dạy." />
      <CourseLink to="/instructor/courses/new">+ Tạo khóa học</CourseLink>
      <CourseFilters
        statuses
        onApply={(value) => {
          setPage(1)
          setFilters(value)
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
            <CourseTable items={query.data.items} actions={actions} />
            <Pages data={query.data.pagination} setPage={setPage} busy={query.isFetching} />
          </>
        )}
      </Panel>
      <CommandDialog controller={controller} />
    </div>
  )
}
export function CreateCoursePage() {
  const mutation = useCourseCommand()
  const [dirty, setDirty] = useState(false)
  const navigation = useCourseNavigation(dirty, mutation.isPending)
  return (
    <div className="space-y-5">
      <CourseLink to="/instructor/courses">← Khóa học của tôi</CourseLink>
      <PageHeader
        title="Tạo khóa học"
        description="Lưu bản nháp trước khi bổ sung chương và bài học."
      />
      {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
      <MetadataForm
        busy={mutation.isPending}
        onDirtyChange={setDirty}
        onSave={(data, markSaved) =>
          mutation.mutate({
            path: '/courses',
            method: 'POST',
            json: data,
            schema: managedSchema,
            after: (value) => {
              markSaved()
              navigation.navigateAfterSave(
                `/instructor/courses/${managedSchema.parse(value).id}/edit`,
              )
            },
          })
        }
      />
      <CourseNavigationDialog blocker={navigation.blocker} busy={mutation.isPending} />
    </div>
  )
}
export function EditCoursePage() {
  const { courseId = '' } = useParams()
  return <CourseEditor key={courseId} courseId={courseId} />
}
function CourseEditor({ courseId }: { courseId: string }) {
  const { user } = useAuth()
  const fetching = useIsFetching({ queryKey: ['course', user?.id, user?.role] })
  const query = useCourseQuery(`/courses/${encodeURIComponent(courseId)}`, managedSchema)
  const outline = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}/content`,
    outlineSchema,
    'private',
    !!query.data,
  )
  const mutation = useCourseCommand()
  const controller = useConfirmedCommand()
  const course = query.data
  const [selectedLesson, setSelectedLesson] = useState<string | null>(null)
  const [lessonDirty, setLessonDirty] = useState(false)
  const [metadataDirty, setMetadataDirty] = useState(false)
  const [contentDirty, setContentDirty] = useState(false)
  const [lessonBusy, setLessonBusy] = useState(false)
  const [contentBusy, setContentBusy] = useState(false)
  const [moving, setMoving] = useState<MoveSelection | null>(null)
  const [moveBusy, setMoveBusy] = useState(false)
  const [moved, setMoved] = useState<{ id: string; message: string } | null>(null)
  const hasUnsavedChanges = lessonDirty || metadataDirty || contentDirty
  const busy =
    mutation.isPending || controller.mutation.isPending || lessonBusy || contentBusy || moveBusy
  const navigation = useCourseNavigation(hasUnsavedChanges, busy)
  const editable = course?.status === 'DRAFT'
  const readOnly = !editable || !!query.error || !!outline.error
  const canMove =
    !readOnly &&
    !busy &&
    !hasUnsavedChanges &&
    !fetching &&
    user?.role === 'INSTRUCTOR' &&
    course?.instructorId === user.id &&
    course.id === courseId &&
    outline.data?.id === course.id &&
    outline.data.status === 'DRAFT' &&
    outline.data.canManage &&
    outline.data.chapters.length === course.chapterCount &&
    outline.data.chapters.reduce((sum, ch) => sum + ch.lessons.length, 0) === outline.data.total
  const keepEditor = editable || hasUnsavedChanges
  const [pendingLesson, setPendingLesson] = useState<string | null>(null)
  const [discardOpen, setDiscardOpen] = useState(false)
  function transition(suffix: string, title: string, message: string, danger = false) {
    if (busy || hasUnsavedChanges || query.error || outline.error) return
    controller.choose({
      title,
      message,
      danger,
      command: { path: `/courses/${courseId}/${suffix}`, method: 'POST', schema: managedSchema },
    })
  }
  function requestSelect(id: string) {
    if (busy || id === selectedLesson) return
    if (lessonDirty) {
      setPendingLesson(id)
      setDiscardOpen(true)
      return
    }
    setSelectedLesson(id)
  }
  function requestClose() {
    if (busy) return
    if (lessonDirty) {
      setPendingLesson(null)
      setDiscardOpen(true)
      return
    }
    setSelectedLesson(null)
  }
  function discardAndContinue() {
    setLessonDirty(false)
    setSelectedLesson(pendingLesson)
    setPendingLesson(null)
    setDiscardOpen(false)
  }
  const selectedExists =
    !!selectedLesson &&
    (lessonDirty ||
      !!outline.data?.chapters.some((ch) =>
        ch.lessons.some((lesson) => lesson.id === selectedLesson),
      ))
  return (
    <div className="space-y-5">
      <CourseLink to="/instructor/courses">← Khóa học của tôi</CourseLink>
      <PageHeader title="Quản lý khóa học" />
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {course && canUseCachedData(query.error) && (
        <>
          <Panel className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold break-words">{course.title}</h2>
              <CourseStatus status={course.status} />
            </div>
            {course.moderationReason && (
              <Alert tone="info">Lý do kiểm duyệt: {course.moderationReason}</Alert>
            )}
            <div className="flex flex-wrap gap-2">
              <CourseLink to={`/instructor/courses/${course.id}/students`}>
                Tiến độ học viên
              </CourseLink>
              {course.status === 'DRAFT' && (
                <Button
                  disabled={
                    !outline.data ||
                    outline.data.total === 0 ||
                    hasUnsavedChanges ||
                    busy ||
                    !!outline.error ||
                    !!query.error
                  }
                  onClick={() =>
                    transition(
                      'submit',
                      'Gửi kiểm duyệt?',
                      'Khóa học sẽ bị khóa chỉnh sửa trong thời gian chờ kiểm duyệt.',
                    )
                  }
                >
                  Gửi kiểm duyệt
                </Button>
              )}
              {(course.status === 'PUBLISHED' || course.status === 'REJECTED') && (
                <Button
                  variant="secondary"
                  disabled={busy || hasUnsavedChanges || !!query.error || !!outline.error}
                  onClick={() =>
                    transition(
                      'reopen-draft',
                      'Chuyển về bản nháp?',
                      'Khóa học sẽ tạm ẩn khỏi danh mục. Học viên đã ghi danh giữ nguyên Enrollment và tiến độ; quyền đọc nội dung được khôi phục sau khi duyệt lại.',
                    )
                  }
                >
                  Chuyển về bản nháp
                </Button>
              )}
              {course.status === 'PUBLISHED' && (
                <Button
                  variant="danger"
                  disabled={busy || hasUnsavedChanges || !!query.error || !!outline.error}
                  onClick={() =>
                    transition(
                      'archive',
                      'Lưu trữ khóa học?',
                      'Khóa học ngừng nhận ghi danh mới; học viên đã ghi danh vẫn có thể tiếp tục học.',
                      true,
                    )
                  }
                >
                  Lưu trữ
                </Button>
              )}
              {course.status === 'ARCHIVED' &&
                outline.data?.status === 'ARCHIVED' &&
                outline.data.canRestore === true &&
                !outline.error &&
                !outline.isFetching && (
                  <Button
                    disabled={busy || hasUnsavedChanges || !!query.error || !!outline.error}
                    onClick={() =>
                      transition(
                        'restore',
                        'Khôi phục khóa học?',
                        'Khóa học được đưa về Bản nháp. Bạn cần gửi kiểm duyệt và được Admin phê duyệt lại trước khi xuất bản.',
                      )
                    }
                  >
                    Khôi phục về bản nháp
                  </Button>
                )}
            </div>
            {course.status === 'DRAFT' && outline.data?.total === 0 && (
              <p className="text-sm text-slate-500">
                Thêm ít nhất một bài học trước khi gửi duyệt.
              </p>
            )}
            {course.status === 'PENDING' && (
              <Alert>Đang chờ kiểm duyệt. Không thể chỉnh sửa.</Alert>
            )}
            {course.status === 'ARCHIVED' && (
              <Alert>
                Khóa học đã lưu trữ. Học viên cũ giữ nguyên dữ liệu học tập; khôi phục sẽ đưa khóa
                học về Bản nháp và cần kiểm duyệt lại.
              </Alert>
            )}
            {course.status === 'ARCHIVED' &&
              outline.data?.status === 'ARCHIVED' &&
              !outline.error &&
              !outline.isFetching &&
              outline.data.canRestore !== true && (
                <Alert>
                  Liên hệ Admin để khôi phục khóa học này. Bạn không có quyền tự khôi phục hoặc chưa
                  có lịch sử lưu trữ xác minh được.
                </Alert>
              )}
          </Panel>
          {keepEditor ? (
            <>
              {readOnly && hasUnsavedChanges && (
                <Alert tone="error">
                  Hiện không thể lưu. Kiểm tra lại trạng thái khóa học; nội dung đang nhập vẫn được
                  giữ trên trang.
                </Alert>
              )}
              {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
              {mutation.isSuccess && <Alert tone="success">Đã lưu thông tin khóa học.</Alert>}
              <MetadataForm
                key={course.id}
                initial={course}
                busy={busy || readOnly}
                onDirtyChange={setMetadataDirty}
                onSave={(data, markSaved) =>
                  mutation.mutate({
                    path: `/courses/${courseId}`,
                    method: 'PATCH',
                    json: data,
                    schema: managedSchema,
                    after: markSaved,
                  })
                }
              />
            </>
          ) : (
            <Panel>
              <h2 className="font-semibold">Thông tin khóa học</h2>
              <p className="whitespace-pre-wrap break-words">{course.description}</p>
            </Panel>
          )}
          <QueryState
            pending={outline.isPending}
            error={outline.error}
            retry={() => {
              void outline.refetch()
            }}
          />
          {outline.data && canUseCachedData(outline.error) && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(19rem,0.9fr)_minmax(0,1.4fr)]">
              <ContentEditor
                outline={outline.data}
                onMove={
                  canMove
                    ? (selection) => {
                        setMoved(null)
                        setMoving(selection)
                      }
                    : undefined
                }
                moved={moved}
                editable={keepEditor}
                hasUnsavedChanges={hasUnsavedChanges}
                externalBusy={busy}
                readOnly={readOnly}
                onDirtyChange={setContentDirty}
                onBusyChange={setContentBusy}
                navigationBlocked={navigation.blocker.state === 'blocked'}
                selectedLessonId={selectedLesson}
                onSelect={requestSelect}
              />
              <div className="min-w-0 xl:sticky xl:top-4">
                {selectedExists ? (
                  <LessonEditor
                    key={selectedLesson}
                    id={selectedLesson!}
                    editable={keepEditor}
                    close={requestClose}
                    onDirtyChange={setLessonDirty}
                    onBusyChange={setLessonBusy}
                    externalBusy={busy}
                    readOnly={readOnly}
                  />
                ) : (
                  <Panel>
                    <EmptyState
                      title="Chọn một bài học"
                      description="Chọn bài học trong danh sách để xem nội dung hoặc chỉnh sửa. Trên máy tính, nội dung sẽ mở tại khu vực này."
                    />
                  </Panel>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {moving && (
        <MoveLessonDialog
          initial={moving}
          ready={canMove}
          busy={moveBusy}
          hidden={navigation.blocker.state === 'blocked'}
          onBusyChange={setMoveBusy}
          onCancel={() => setMoving(null)}
          onMoved={(id, message) => {
            setMoving(null)
            setMoved({ id, message })
            setSelectedLesson((previous) => previous ?? id)
          }}
        />
      )}
      {navigation.blocker.state !== 'blocked' && <CommandDialog controller={controller} />}
      <CourseNavigationDialog blocker={navigation.blocker} busy={busy} />
      {discardOpen && navigation.blocker.state !== 'blocked' && (
        <ConfirmationDialog
          title="Bỏ thay đổi chưa lưu?"
          danger
          busy={false}
          onCancel={() => {
            setDiscardOpen(false)
            setPendingLesson(null)
          }}
          onConfirm={discardAndContinue}
        >
          <p>
            Các thay đổi của bài học hiện tại chưa được lưu. Nếu tiếp tục, nội dung chỉnh sửa sẽ bị
            bỏ.
          </p>
        </ConfirmationDialog>
      )}
    </div>
  )
}
function ChapterForm({
  initial = '',
  busy,
  onSave,
  label,
  onDirtyChange,
}: {
  initial?: string
  busy: boolean
  onSave: (title: string) => void
  label: string
  onDirtyChange: (dirty: boolean) => void
}) {
  const draft = useCourseDraft({ title: initial }, onDirtyChange)
  const { title } = draft.values
  const [error, setError] = useState(false)
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const result = chapterInput.safeParse({ title })
        setError(!result.success)
        if (!busy && result.success) onSave(result.data.title)
      }}
    >
      <label className="min-w-48 flex-1 text-sm font-medium">
        Tên chương
        <TextInput
          value={title}
          maxLength={150}
          required
          disabled={busy}
          onChange={(e) => draft.update('title', e.target.value)}
        />
      </label>
      <Button type="submit" busy={busy}>
        {label}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          Tên chương không hợp lệ.
        </p>
      )}
    </form>
  )
}
function ContentEditor({
  outline,
  onMove,
  moved,
  editable,
  hasUnsavedChanges,
  selectedLessonId,
  onSelect,
  externalBusy,
  readOnly,
  onDirtyChange,
  onBusyChange,
  navigationBlocked,
}: {
  outline: Outline
  onMove?: (selection: MoveSelection) => void
  moved: { id: string; message: string } | null
  editable: boolean
  hasUnsavedChanges: boolean
  selectedLessonId: string | null
  onSelect: (id: string) => void
  externalBusy: boolean
  readOnly: boolean
  onDirtyChange: (dirty: boolean) => void
  onBusyChange: (busy: boolean) => void
  navigationBlocked: boolean
}) {
  const mutation = useCourseCommand()
  const controller = useConfirmedCommand()
  const [adding, setAdding] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newChapter, setNewChapter] = useState(false)
  const [chapterDirty, setChapterDirty] = useState(false)
  const [renameDirty, setRenameDirty] = useState(false)
  const [newLessonDirty, setNewLessonDirty] = useState(false)
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null)
  const dirty = chapterDirty || renameDirty || newLessonDirty
  const movedButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (moved && !navigationBlocked) movedButton.current?.focus()
  }, [moved, navigationBlocked])
  const localBusy = mutation.isPending || controller.mutation.isPending
  useEffect(() => {
    onDirtyChange(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])
  useEffect(() => {
    onBusyChange(localBusy)
  }, [localBusy, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  function changeForm(isDirty: boolean, action: () => void) {
    if (localBusy || externalBusy) return
    if (isDirty) setDiscardAction(() => action)
    else action()
  }
  function reorder(path: string, ids: string[], id: string, direction: -1 | 1) {
    mutation.mutate({
      path,
      method: 'PATCH',
      json: { orderedIds: shiftOrder(ids, id, direction) },
      schema: emptyResponse,
    })
  }
  function deleteReason(kind: 'chapters' | 'lessons', id: string) {
    if (hasUnsavedChanges) return 'Lưu hoặc bỏ các thay đổi chưa lưu trước khi xóa.'
    const policy = outline.deletionPolicy
    if (!policy || outline.status !== 'DRAFT') return 'Chưa xác minh được quyền xóa. Hãy làm mới.'
    const blocked = kind === 'chapters' ? policy.blockedChapterIds : policy.blockedLessonIds
    return blocked.includes(id)
      ? 'Có tiến độ học tập hoặc tài nguyên đính kèm cần bảo toàn.'
      : undefined
  }
  function remove(path: string, label: string) {
    if (!editable || hasUnsavedChanges || !outline.deletionPolicy) return
    controller.choose({
      title: 'Xác nhận xóa nội dung',
      message: `Xóa “${label}” vĩnh viễn? Nếu là chương, các bài học trong chương cũng bị xóa. Tổng số bài học và tỷ lệ tiến độ hiện tại có thể thay đổi. Hệ thống không xóa dữ liệu tiến độ đã lưu.`,
      danger: true,
      command: { path, method: 'DELETE', schema: emptyResponse },
    })
  }
  const busy = localBusy || externalBusy || readOnly
  return (
    <Panel className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Chương và bài học</h2>
          <p className="text-sm text-slate-500">
            {outline.chapters.length} chương · {outline.total} bài học
          </p>
        </div>
        {editable && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => changeForm(chapterDirty, () => setNewChapter((value) => !value))}
          >
            + Thêm chương
          </Button>
        )}
      </div>
      {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
      {moved && <Alert tone="success">{moved.message}</Alert>}
      {editable && (
        <Alert>
          Chỉ xóa được chương hoặc bài học chưa có tiến độ học tập và không có tài nguyên đính kèm.
          Dữ liệu ghi danh và lịch sử học tập được giữ nguyên.
        </Alert>
      )}
      {newChapter && editable && (
        <ChapterForm
          busy={busy}
          label="Tạo chương"
          onDirtyChange={setChapterDirty}
          onSave={(title) =>
            mutation.mutate({
              path: `/courses/${outline.id}/chapters`,
              method: 'POST',
              json: { title },
              schema: chapterResponse,
              after: () => setNewChapter(false),
            })
          }
        />
      )}
      {!outline.chapters.length && (
        <EmptyState
          title="Chưa có chương nào."
          description="Thêm chương đầu tiên để bắt đầu xây dựng nội dung khóa học."
        />
      )}
      <div className="space-y-3">
        {outline.chapters.map((chapter, index) => {
          const canMoveFromChapter =
            onMove &&
            !dirty &&
            !busy &&
            outline.chapters.some(
              (ch) => ch.id !== chapter.id && ch.lessons.length < maxLessonsPerChapter,
            )
          const chapterItems: ActionMenuItem[] = [
            {
              id: 'add-lesson',
              label: 'Thêm bài học',
              onSelect: () =>
                changeForm(newLessonDirty, () =>
                  setAdding(adding === chapter.id ? null : chapter.id),
                ),
            },
            {
              id: 'rename',
              label: 'Đổi tên chương',
              onSelect: () =>
                changeForm(renameDirty, () =>
                  setRenaming(renaming === chapter.id ? null : chapter.id),
                ),
            },
            ...(index > 0
              ? [
                  {
                    id: 'up',
                    label: 'Di chuyển chương lên',
                    onSelect: () =>
                      reorder(
                        `/courses/${outline.id}/chapters/reorder`,
                        outline.chapters.map((item) => item.id),
                        chapter.id,
                        -1,
                      ),
                  },
                ]
              : []),
            ...(index < outline.chapters.length - 1
              ? [
                  {
                    id: 'down',
                    label: 'Di chuyển chương xuống',
                    onSelect: () =>
                      reorder(
                        `/courses/${outline.id}/chapters/reorder`,
                        outline.chapters.map((item) => item.id),
                        chapter.id,
                        1,
                      ),
                  },
                ]
              : []),
            {
              id: 'delete',
              label: 'Xóa chương',
              tone: 'danger' as const,
              onSelect: () => remove(`/chapters/${chapter.id}`, chapter.title),
              disabledReason: deleteReason('chapters', chapter.id),
            },
          ]
          return (
            <section
              key={chapter.id}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4"
            >
              <div className="flex min-w-0 items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words font-semibold">
                    {index + 1}. {chapter.title}
                  </h3>
                  <p className="text-xs text-slate-500">{chapter.lessons.length} bài học</p>
                </div>
                {editable && (
                  <ActionMenu
                    compact
                    label={`Thao tác chương: ${chapter.title}`}
                    items={chapterItems}
                    disabled={busy}
                  />
                )}
              </div>
              {renaming === chapter.id && editable && (
                <ChapterForm
                  initial={chapter.title}
                  busy={busy}
                  label="Lưu tên chương"
                  onDirtyChange={setRenameDirty}
                  onSave={(title) =>
                    mutation.mutate({
                      path: `/chapters/${chapter.id}`,
                      method: 'PATCH',
                      json: { title },
                      schema: chapterResponse,
                      after: () => setRenaming(null),
                    })
                  }
                />
              )}
              {!chapter.lessons.length && (
                <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                  Chương này chưa có bài học.
                </p>
              )}
              <ul className="space-y-1">
                {chapter.lessons.map((lesson, lessonIndex) => {
                  const lessonItems: ActionMenuItem[] = [
                    { id: 'edit', label: 'Chỉnh sửa bài học', onSelect: () => onSelect(lesson.id) },
                    ...(canMoveFromChapter
                      ? [
                          {
                            id: 'move',
                            label: 'Chuyển sang chương khác',
                            onSelect: () => onMove({ outline, source: chapter, lesson }),
                          },
                        ]
                      : []),
                    ...(lessonIndex > 0
                      ? [
                          {
                            id: 'up',
                            label: 'Di chuyển bài học lên',
                            onSelect: () =>
                              reorder(
                                `/chapters/${chapter.id}/lessons/reorder`,
                                chapter.lessons.map((item) => item.id),
                                lesson.id,
                                -1,
                              ),
                          },
                        ]
                      : []),
                    ...(lessonIndex < chapter.lessons.length - 1
                      ? [
                          {
                            id: 'down',
                            label: 'Di chuyển bài học xuống',
                            onSelect: () =>
                              reorder(
                                `/chapters/${chapter.id}/lessons/reorder`,
                                chapter.lessons.map((item) => item.id),
                                lesson.id,
                                1,
                              ),
                          },
                        ]
                      : []),
                    {
                      id: 'delete',
                      label: 'Xóa bài học',
                      tone: 'danger' as const,
                      onSelect: () => remove(`/lessons/${lesson.id}`, lesson.title),
                      disabledReason: deleteReason('lessons', lesson.id),
                    },
                  ]
                  return (
                    <li
                      key={lesson.id}
                      className={`flex min-w-0 items-center gap-2 rounded-lg p-2 ${selectedLessonId === lesson.id ? 'bg-indigo-50 ring-1 ring-indigo-200' : 'hover:bg-slate-50'}`}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-indigo-600"
                        aria-label={`Mở bài học: ${lesson.title}`}
                        ref={moved?.id === lesson.id ? movedButton : undefined}
                        onClick={() => onSelect(lesson.id)}
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-xs font-semibold text-slate-600">
                          {lessonIndex + 1}
                        </span>
                        <span className="min-w-0 truncate text-sm font-medium text-slate-800">
                          {lesson.title}
                        </span>
                      </button>
                      {editable && (
                        <ActionMenu
                          compact
                          label={`Thao tác bài học: ${lesson.title}`}
                          items={lessonItems}
                          disabled={busy}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
              {adding === chapter.id && editable && (
                <div className="rounded-lg bg-slate-50 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-sm font-semibold">Bài học mới</h4>
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => changeForm(newLessonDirty, () => setAdding(null))}
                    >
                      Đóng
                    </Button>
                  </div>
                  <LessonForm
                    busy={busy}
                    onDirtyChange={setNewLessonDirty}
                    onSave={(data) =>
                      mutation.mutate({
                        path: `/chapters/${chapter.id}/lessons`,
                        method: 'POST',
                        json: data,
                        schema: lessonResponse,
                        after: () => setAdding(null),
                      })
                    }
                  />
                </div>
              )}
            </section>
          )
        })}
      </div>
      {!navigationBlocked && <CommandDialog controller={controller} />}
      {discardAction && !navigationBlocked && (
        <ConfirmationDialog
          title="Bỏ thay đổi chưa lưu?"
          danger
          busy={busy}
          onCancel={() => setDiscardAction(null)}
          onConfirm={() => {
            discardAction()
            setDiscardAction(null)
          }}
        >
          <p>Nội dung đang nhập trong biểu mẫu này sẽ bị bỏ.</p>
        </ConfirmationDialog>
      )}
    </Panel>
  )
}
function LessonForm({
  initial,
  busy,
  onSave,
  onDirtyChange,
  label,
}: {
  initial?: LessonDetail
  busy: boolean
  onSave: (data: z.infer<typeof lessonInputSchema>, markSaved: () => void) => void
  onDirtyChange?: (dirty: boolean) => void
  label?: string
}) {
  const draft = useCourseDraft(
    {
      title: initial?.title ?? '',
      markdown: initial?.markdown ?? '',
      video: initial?.videoUrl ?? '',
    },
    onDirtyChange,
  )
  const { title, markdown, video } = draft.values
  const { dirty } = draft
  const [error, setError] = useState(false)
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        const result = lessonInputSchema.safeParse({
          title,
          markdown,
          videoUrl: video.trim() || null,
        })
        setError(!result.success)
        if (!busy && result.success)
          onSave(result.data, () =>
            draft.markSaved({
              title: result.data.title,
              markdown: result.data.markdown ?? '',
              video: result.data.videoUrl ?? '',
            }),
          )
      }}
    >
      {initial && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">Chỉnh sửa bài học đã lưu</p>
          {dirty ? (
            <span className="text-xs font-medium text-amber-700">Có thay đổi chưa lưu</span>
          ) : (
            <span className="text-xs font-medium text-emerald-700">Đã lưu</span>
          )}
        </div>
      )}
      <label className="block text-sm font-medium">
        Tên bài học
        <TextInput
          value={title}
          required
          maxLength={150}
          disabled={busy}
          onChange={(event) => draft.update('title', event.target.value)}
        />
      </label>
      <label className="block text-sm font-medium">
        Nội dung Markdown
        <TextArea
          rows={initial ? 12 : 8}
          maxLength={20000}
          value={markdown}
          disabled={busy}
          onChange={(event) => draft.update('markdown', event.target.value)}
        />
      </label>
      <p className="text-xs text-slate-500">
        Hỗ trợ tiêu đề, chữ đậm, danh sách, mã và liên kết HTTPS. HTML không được thực thi.
      </p>
      <label className="block text-sm font-medium">
        Liên kết video HTTPS (tùy chọn)
        <TextInput
          type="url"
          maxLength={2048}
          value={video}
          disabled={busy}
          onChange={(event) => draft.update('video', event.target.value)}
          placeholder="https://…"
        />
      </label>
      {error && (
        <Alert tone="error">
          Nội dung không hợp lệ. Kiểm tra tiêu đề, độ dài và liên kết HTTPS.
        </Alert>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">Xem trước nội dung</summary>
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-4">
          <CourseMarkdown source={markdown} />
        </div>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">
          {initial
            ? 'Các thay đổi chỉ có hiệu lực sau khi lưu.'
            : 'Lưu bài học để thêm vào chương.'}
        </p>
        <Button type="submit" busy={busy} disabled={!!initial && !dirty}>
          {label ?? (initial ? 'Lưu thay đổi' : 'Lưu bài học')}
        </Button>
      </div>
    </form>
  )
}
function LessonEditor({
  id,
  editable,
  close,
  onDirtyChange,
  onBusyChange,
  externalBusy,
  readOnly,
}: {
  id: string
  editable: boolean
  close: () => void
  onDirtyChange: (dirty: boolean) => void
  onBusyChange: (busy: boolean) => void
  externalBusy: boolean
  readOnly: boolean
}) {
  const query = useCourseQuery(`/lessons/${id}`, lessonDetailSchema)
  const mutation = useCourseCommand()
  useEffect(() => {
    onBusyChange(mutation.isPending)
  }, [mutation.isPending, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  return (
    <Panel className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{editable ? 'Chỉnh sửa bài học' : 'Nội dung bài học'}</h2>
          <p className="text-xs text-slate-500">
            {editable
              ? 'Cập nhật tiêu đề, nội dung và tài nguyên.'
              : 'Xem trước nội dung khóa học.'}
          </p>
        </div>
        <Button variant="secondary" disabled={externalBusy || mutation.isPending} onClick={close}>
          Đóng
        </Button>
      </div>
      <QueryState
        pending={query.isPending}
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {mutation.error && <Alert tone="error">{courseError(mutation.error)}</Alert>}
      {mutation.isSuccess && <Alert tone="success">Đã lưu bài học.</Alert>}
      {query.data &&
        canUseCachedData(query.error) &&
        (editable ? (
          <LessonForm
            initial={query.data}
            busy={externalBusy || mutation.isPending || readOnly || !!query.error}
            onDirtyChange={onDirtyChange}
            onSave={(data, markSaved) =>
              mutation.mutate({
                path: `/lessons/${id}`,
                method: 'PATCH',
                json: data,
                schema: lessonResponse,
                after: () => {
                  markSaved()
                  void query.refetch()
                },
              })
            }
          />
        ) : (
          <>
            <h3 className="text-lg font-semibold">{query.data.title}</h3>
            <CourseMarkdown source={query.data.markdown} />
            <LessonVideo url={query.data.videoUrl} />
          </>
        ))}
    </Panel>
  )
}
export function CourseStudentsPage() {
  const { courseId = '' } = useParams()
  const [page, setPage] = useState(1)
  const query = useCourseQuery(
    `/courses/${encodeURIComponent(courseId)}/students/progress?${buildCourseQuery(page)}`,
    studentsSchema,
  )
  return (
    <div className="space-y-5">
      <CourseLink to={`/instructor/courses/${courseId}/edit`}>← Quản lý khóa học</CourseLink>
      <PageHeader
        title="Tiến độ học viên"
        description="Chỉ hiển thị người học đã ghi danh vào khóa học của bạn."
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
            {!query.data.items.length ? (
              <EmptyState title="Chưa có người học ghi danh." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[500px] text-sm">
                  <caption className="sr-only">Tiến độ học viên</caption>
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="p-3 text-left" scope="col">
                        Học viên
                      </th>
                      <th className="p-3 text-center" scope="col">
                        Hoàn thành
                      </th>
                      <th className="p-3 text-center" scope="col">
                        Tiến độ
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 align-middle">
                        <td className="p-3 text-left">{row.user.displayName}</td>
                        <td className="p-3 text-center">
                          {row.completed}/{row.total}
                        </td>
                        <td className="p-3 text-center tabular-nums">{row.progress}%</td>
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
