import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Alert, Button, SelectInput } from '../../components/ui/primitives'
import { ApiError } from '../../lib/api/api-error'
import { useAuth } from '../auth/auth.context'
import { emptyResponse, maxLessonsPerChapter, type Outline } from './course-data'
import { courseError, privateCourseKey, useCourseCommand } from './course-hooks'

type Chapter = Outline['chapters'][number]
export type MoveSelection = {
  outline: Outline
  source: Chapter
  lesson: Chapter['lessons'][number]
}
type MoveRequest = {
  sourceChapterId: string
  destinationChapterId: string
  destinationIndex: number
  expectedSourceIds: string[]
  expectedDestinationIds: string[]
}

// The native modal makes the editor inert. Wrap Tab at the enabled controls
// so keyboard users stay in the dialog even when a select or action is disabled.
function wrapTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return
  const controls = event.currentTarget.querySelectorAll<HTMLElement>(
    'select:enabled, button:enabled',
  )
  const first = controls[0]
  const last = controls[controls.length - 1]
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}

function matchesMove(outline: Outline, lessonId: string, input: MoveRequest) {
  function matches(chapterId: string, ids: string[]) {
    const lessons = outline.chapters.find((ch) => ch.id === chapterId)?.lessons
    return (
      lessons?.length === ids.length &&
      lessons.every((lesson, i) => lesson.id === ids[i] && lesson.sortOrder === i + 1)
    )
  }
  const destination = [...input.expectedDestinationIds]
  destination.splice(input.destinationIndex, 0, lessonId)
  return (
    matches(
      input.sourceChapterId,
      input.expectedSourceIds.filter((id) => id !== lessonId),
    ) && matches(input.destinationChapterId, destination)
  )
}

export function MoveLessonDialog({
  initial,
  ready,
  hidden,
  busy,
  onBusyChange,
  onCancel,
  onMoved,
}: {
  initial: MoveSelection
  ready: boolean
  hidden: boolean
  busy: boolean
  onBusyChange: (busy: boolean) => void
  onCancel: () => void
  onMoved: (lessonId: string, message: string) => void
}) {
  const { user } = useAuth()
  const client = useQueryClient()
  const mutation = useCourseCommand({ singleAttempt: true })
  // Freeze the whole outline on open, even when the destination is chosen after a refetch.
  const [{ outline, source, lesson }, setSnapshot] = useState(initial)
  const [target, setTarget] = useState('')
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  const [unverified, setUnverified] = useState<MoveRequest | null>(null)
  const [refreshed, setRefreshed] = useState(false)
  const reloadButton = useRef<HTMLButtonElement>(null)
  const destinationLabel = useRef<HTMLLabelElement>(null)
  const pendingFocus = useRef<'reload' | 'destination' | null>(null)
  const destination = outline.chapters.find((ch) => ch.id === target && ch.id !== source.id)
  const disabled = busy || !ready || !!error

  // Wait for the committed, enabled control, including when navigation hid this dialog.
  useEffect(() => {
    if (hidden || busy || !pendingFocus.current) return
    const control =
      pendingFocus.current === 'reload' ? reloadButton.current : destinationLabel.current?.control
    if (!control || control.matches(':disabled')) return
    pendingFocus.current = null
    control.focus()
  }, [busy, hidden, ready, error, refreshed])

  function showError(message: string) {
    pendingFocus.current = 'reload'
    setError(message)
  }

  function readOutline() {
    const state = client.getQueryState<Outline>(
      privateCourseKey(user, `/courses/${outline.id}/content`),
    )
    if (
      state?.status !== 'success' ||
      state.isInvalidated ||
      state.fetchStatus !== 'idle' ||
      state.data?.id !== outline.id ||
      !state.data.canManage
    )
      return
    return state.data
  }
  function verify(current: Outline | undefined, input: MoveRequest) {
    if (!current || !matchesMove(current, lesson.id, input)) return false
    const chapter = current.chapters.find((ch) => ch.id === input.destinationChapterId)!
    onMoved(
      lesson.id,
      `“${lesson.title}” đã ở vị trí ${input.destinationIndex + 1} trong chương “${chapter.title}”.`,
    )
    return true
  }
  async function submit() {
    if (disabled || !destination || destination.lessons.length >= maxLessonsPerChapter) return
    const input: MoveRequest = {
      sourceChapterId: source.id,
      destinationChapterId: destination.id,
      destinationIndex: index,
      expectedSourceIds: source.lessons.map((row) => row.id),
      expectedDestinationIds: destination.lessons.map((row) => row.id),
    }
    onBusyChange(true)
    setRefreshed(false)
    try {
      await mutation.mutateAsync({
        path: `/courses/${outline.id}/lessons/${lesson.id}/move`,
        method: 'PATCH',
        json: input,
        schema: emptyResponse,
      })
      // useCourseCommand waits for invalidation and the active curriculum refetch.
      if (!verify(readOutline(), input)) {
        setUnverified(input)
        showError(
          'Máy chủ đã nhận thao tác nhưng chưa xác minh được thứ tự mới. Hãy tải lại trước khi tiếp tục.',
        )
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status && cause.status < 500) {
        showError(
          cause.status === 409
            ? 'Chương trình hoặc trạng thái khóa học đã thay đổi. Hãy tải lại và xác nhận lại.'
            : courseError(cause),
        )
      } else {
        setUnverified(input)
        showError('Chưa rõ bài học đã được chuyển hay chưa. Hãy tải lại để kiểm tra kết quả.')
      }
    } finally {
      onBusyChange(false)
    }
  }
  async function reload() {
    if (busy) return
    onBusyChange(true)
    try {
      await client.invalidateQueries({ queryKey: ['course'] }, { throwOnError: true })
      const latest = readOutline()
      if (!latest) throw new Error('Curriculum unavailable')
      if (unverified && verify(latest, unverified)) return
      const chapter = latest.chapters.find((ch) => ch.id === source.id)
      const item = chapter?.lessons.find((row) => row.id === lesson.id)
      if (!chapter || !item || latest.status !== 'DRAFT') {
        showError(
          'Bài học không còn ở chương nguồn hoặc khóa học đã bị khóa. Hãy đóng hộp thoại và kiểm tra lại.',
        )
        return
      }
      pendingFocus.current = 'destination'
      setSnapshot({ outline: latest, source: chapter, lesson: item })
      setTarget('')
      setIndex(0)
      setUnverified(null)
      setError('')
      setRefreshed(true)
    } catch {
      showError('Chưa tải được chương trình. Hãy thử tải lại.')
    } finally {
      onBusyChange(false)
    }
  }

  if (hidden) return null
  return (
    <ConfirmationDialog
      title="Chuyển sang chương khác"
      confirmLabel="Chuyển bài học"
      scrollableBody
      onKeyDown={wrapTab}
      busy={busy}
      confirmDisabled={
        disabled || !destination || destination.lessons.length >= maxLessonsPerChapter
      }
      onCancel={onCancel}
      onConfirm={() => void submit()}
    >
      <p>
        <strong className="text-slate-900">{lesson.title}</strong> đang ở chương “{source.title}”.
      </p>
      <label ref={destinationLabel} className="block font-medium">
        Chương đích
        <SelectInput
          disabled={disabled}
          value={target}
          onChange={(event) => {
            const value = event.target.value
            setTarget(value)
            setIndex(outline.chapters.find((ch) => ch.id === value)?.lessons.length ?? 0)
          }}
        >
          <option value="">Chọn chương đích</option>
          {outline.chapters.map(
            (chapter, i) =>
              chapter.id !== source.id && (
                <option
                  key={chapter.id}
                  value={chapter.id}
                  disabled={chapter.lessons.length >= maxLessonsPerChapter}
                >
                  {i + 1}. {chapter.title} (
                  {chapter.lessons.length >= maxLessonsPerChapter
                    ? `đã đủ ${maxLessonsPerChapter} bài`
                    : `${chapter.lessons.length} bài`}
                  )
                </option>
              ),
          )}
        </SelectInput>
      </label>
      <label className="block font-medium">
        Vị trí chèn
        <SelectInput
          disabled={disabled || !destination}
          value={index}
          onChange={(event) => setIndex(Number(event.target.value))}
        >
          {destination?.lessons.map((row, i) => (
            <option key={row.id} value={i}>
              {i + 1}. Trước “{row.title}”
            </option>
          ))}
          <option value={destination?.lessons.length ?? 0}>
            {destination
              ? destination.lessons.length
                ? `${destination.lessons.length + 1}. Cuối chương`
                : '1. Đầu chương trống'
              : 'Chọn chương trước'}
          </option>
        </SelectInput>
      </label>
      <p>
        Hai chương sẽ được đánh số lại. Thứ tự các bài còn lại và tiến độ học viên được giữ nguyên.
      </p>
      {refreshed && <Alert>Đã tải lại. Chọn chương và vị trí rồi xác nhận lại.</Alert>}
      {(error || (!busy && !ready)) && (
        <>
          <Alert tone="error">{error || 'Chương trình chưa sẵn sàng. Hãy kiểm tra lại.'}</Alert>
          <Button
            ref={reloadButton}
            variant="secondary"
            disabled={busy}
            onClick={() => void reload()}
          >
            Tải lại chương trình
          </Button>
        </>
      )}
    </ConfirmationDialog>
  )
}
