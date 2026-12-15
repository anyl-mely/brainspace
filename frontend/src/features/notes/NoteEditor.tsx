import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui/primitives'
import { cx, focusRing, secondaryLinkClass, strongFieldBorders } from '../../components/ui/styles'
import { CourseMarkdown as Markdown } from '../course/CourseMarkdown'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { useCourseNavigation } from '../course/course-navigation'
import { stamp } from '../library/library-data'
import { DeleteNote, NoteRetry } from './NoteDialogs'
import {
  note,
  noteError,
  type Note,
  useDocuments,
  useNoteChange,
  useNotesKey,
  useNotesQuery,
} from './notes-data'

const list = '/app/notes'
const limit = 32 * 1024
const back = (
  <Link
    className={cx(
      focusRing,
      'inline-flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-indigo-700 hover:underline',
    )}
    to={list}
  >
    <span aria-hidden="true">←</span>Ghi chú của tôi
  </Link>
)

export function NoteEditor() {
  const { noteId } = useParams()
  const key = useNotesKey().join(':') + ':' + noteId
  if (!noteId) return <Editor key={key} />
  if (!z.uuid().safeParse(noteId).success)
    return (
      <>
        {back}
        <Alert tone="error">Không tìm thấy ghi chú.</Alert>
      </>
    )
  return <Existing key={key} id={noteId} />
}

function Existing({ id }: { id: string }) {
  const query = useNotesQuery('/notes/' + id, note)
  if (query.data && query.isFetchedAfterMount && !query.isRefetchError)
    return <Editor initial={query.data} />
  return (
    <div className="space-y-3">
      {back}
      {query.isError ? (
        <NoteRetry error={query.error} retry={() => void query.refetch()} />
      ) : (
        <LoadingState label="Đang tải ghi chú…" />
      )}
    </div>
  )
}

function DocumentSelect({
  initial,
  value,
  onChange,
}: {
  initial?: Note
  value: string
  onChange: (id: string) => void
}) {
  const query = useDocuments()
  const options = query.isFetchedAfterMount ? query.data : undefined
  return (
    <div className="min-w-0 space-y-2">
      <label className="block">
        Tài liệu liên kết (tùy chọn)
        <SelectInput value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Không liên kết tài liệu</option>
          {value && !options?.has(value) && (
            <option value={value}>
              {initial?.document?.id === value ? initial.document.title : 'Tài liệu đã chọn'}
            </option>
          )}
          {options &&
            Array.from(options, ([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
        </SelectInput>
      </label>
      {query.isFetching && (
        <span role="status" className="block text-xs text-slate-600">
          Đang tải tài liệu…
        </span>
      )}
      {query.isError ? (
        <NoteRetry
          error={query.error}
          retry={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
        />
      ) : (
        query.hasNextPage && (
          <Button
            variant="ghost"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            Tải thêm tài liệu
          </Button>
        )
      )}
    </div>
  )
}

function Editor({ initial }: { initial?: Note }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [markdown, setMarkdown] = useState(initial?.markdown ?? '')
  const [documentId, setDocumentId] = useState(initial?.documentId ?? '')
  const [deleting, setDeleting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const change = useNoteChange()
  const busy = change.isPending
  const patch = {
    ...(title.trim() !== (initial?.title ?? '') && { title: title.trim() }),
    ...(markdown !== (initial?.markdown ?? '') && { markdown }),
    ...(documentId !== (initial?.documentId ?? '') && { documentId: documentId || null }),
  }
  const dirty = Object.keys(patch).length > 0
  const { blocker, navigateAfterSave } = useCourseNavigation(dirty, busy)
  const length = Array.from(title.trim()).length
  const bytes = new TextEncoder().encode(markdown).length
  const invalidTitle = length > 150 || (!length && submitted)
  const invalidText =
    title.includes('\0') ||
    markdown.includes('\0') ||
    /\p{Cs}/u.test(title) ||
    /\p{Cs}/u.test(markdown)
  const done = () => navigateAfterSave(list)
  return (
    <div className={cx('space-y-4', strongFieldBorders)}>
      <div>
        {back}
        <PageHeader
          title={initial ? 'Chỉnh sửa ghi chú' : 'Tạo ghi chú'}
          description={
            initial
              ? 'Cập nhật ' + stamp(initial.updatedAt)
              : 'Chỉ bạn có thể xem và chỉnh sửa ghi chú này.'
          }
        />
      </div>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          setSubmitted(true)
          if (!length || length > 150 || bytes > limit || invalidText || busy || deleting) return
          if (initial && !dirty) return
          change.mutate(
            initial
              ? { method: 'PATCH', id: initial.id, json: patch }
              : {
                  method: 'POST',
                  json: { title: title.trim(), markdown, documentId: documentId || null },
                },
            { onSuccess: done },
          )
        }}
      >
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <Panel>
            <div className="grid gap-4 text-sm font-medium text-slate-800 md:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="note-title">Tiêu đề</label>
                <TextInput
                  id="note-title"
                  value={title}
                  aria-required="true"
                  aria-invalid={invalidTitle}
                  aria-describedby="note-title-help"
                  placeholder="Đặt tên cho ghi chú"
                  onChange={(event) => setTitle(event.target.value)}
                />
                <p
                  role={invalidTitle ? 'alert' : undefined}
                  id="note-title-help"
                  className={cx('mt-1 text-xs', invalidTitle ? 'text-red-700' : 'text-slate-600')}
                >
                  {invalidTitle ? 'Nhập tiêu đề từ 1 đến 150 ký tự.' : length + ' / 150 ký tự'}
                </p>
              </div>
              <DocumentSelect initial={initial} value={documentId} onChange={setDocumentId} />
            </div>
            <div className="grid gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
              <div className="min-w-0">
                <label htmlFor="note-markdown" className="text-sm font-semibold text-slate-900">
                  Nội dung Markdown
                </label>
                <TextArea
                  id="note-markdown"
                  aria-invalid={bytes > limit}
                  aria-describedby="note-size"
                  value={markdown}
                  placeholder="Viết ghi chú của bạn…"
                  rows={12}
                  className="block font-mono leading-relaxed"
                  onChange={(event) => setMarkdown(event.target.value)}
                />
                <p
                  role={bytes > limit ? 'alert' : undefined}
                  id="note-size"
                  className={cx(
                    'mt-2 text-xs tabular-nums',
                    bytes > limit ? 'text-red-700' : 'text-slate-600',
                  )}
                >
                  {bytes > limit ? 'Vượt giới hạn 32 KiB. ' : ''}
                  {bytes.toLocaleString('vi-VN')} / 32.768 byte
                </p>
              </div>
              <section aria-label="Xem trước" className="min-w-0">
                <h2 className="text-sm font-semibold leading-6 text-slate-900">Xem trước</h2>
                <div className="mt-1 max-h-96 min-h-28 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm md:min-h-72">
                  {bytes > limit ? (
                    <p>Rút ngắn nội dung để xem trước.</p>
                  ) : (
                    <Markdown source={markdown} />
                  )}
                </div>
              </section>
            </div>
          </Panel>
        </fieldset>
        {invalidText && <Alert tone="error">Tiêu đề hoặc nội dung chứa ký tự không hợp lệ.</Alert>}
        {change.isError && !deleting && <Alert tone="error">{noteError(change.error)}</Alert>}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" busy={busy && !deleting} disabled={busy || (!!initial && !dirty)}>
            Lưu ghi chú
          </Button>
          <Link to={list} className={secondaryLinkClass}>
            Hủy
          </Link>
          {initial && (
            <Button
              variant="danger"
              className="sm:ml-auto"
              disabled={busy}
              onClick={() => {
                change.reset()
                setDeleting(true)
              }}
            >
              Xóa ghi chú
            </Button>
          )}
        </div>
      </form>
      {initial && deleting && (
        <DeleteNote
          item={initial}
          change={change}
          close={() => setDeleting(false)}
          removed={done}
        />
      )}
      <CourseNavigationDialog blocker={blocker} busy={busy} />
    </div>
  )
}
