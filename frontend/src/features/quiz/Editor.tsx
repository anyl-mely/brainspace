import { useEffect, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextInput,
} from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { levelSchema } from '../course/course-data'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { Levels } from '../learning-path/PathShared'
import { DocumentSource } from '../library/DocumentSource'
import { Documents, Generator } from './Generator'
import { QuestionFields } from './QuestionFields'
import { Back, Retry } from './Shared'
import {
  detail,
  eligible,
  empty,
  endpoint,
  errors,
  listing,
  message,
  payload,
  root,
  text,
  useDocument,
  useRead,
  useSave,
  useScope,
  type Detail,
  type Editable,
  type Preview,
} from './quiz-data'

export function NewQuiz() {
  return <Editor key={useScope().join(':') + useLocation().key} />
}
export function EditQuiz() {
  const id = z.uuid().safeParse(useParams().quizId).data
  const key = useScope().join(':')
  const query = useRead(endpoint + '/' + id, detail, !!id, true)
  if (!id) return <Alert tone="error">Đường dẫn không hợp lệ.</Alert>
  if (!query.data)
    return query.isError ? <Retry error={query.error} reload={query.refetch} /> : <LoadingState />
  return (
    <Editor
      key={key + id}
      original={query.data}
      reload={async () => {
        const result = await query.refetch()
        return result.isSuccess ? result.data : undefined
      }}
    />
  )
}
function initialRows(quiz?: Detail): Editable[] {
  return quiz
    ? quiz.questions.map(({ topic, ...q }) => ({
        ...q,
        topicId: topic.id,
        topicLabel: topic.label,
      }))
    : [empty()]
}
function Editor({
  original,
  reload,
}: {
  original?: Detail
  reload?: () => Promise<Detail | undefined>
}) {
  const [base, setBase] = useState(original)
  const [mode, setMode] = useState<'manual' | 'ai'>('manual')
  const [draft, setDraft] = useState<Preview>()
  const [docId, choose] = useState<string>()
  const [picking, pick] = useState(false)
  const [name, setName] = useState(base?.title ?? '')
  const [difficulty, setLevel] = useState<Detail['difficulty']>(base?.difficulty ?? 'BEGINNER')
  const [rows, setRows] = useState(() => initialRows(base))
  const [index, select] = useState(0)
  const [dirty, mark] = useState(false)
  const [checking, validate] = useState(false)
  const [generating, generate] = useState(false)
  const [dialog, ask] = useState<'remove' | 'discard' | 'reload'>()
  const [reloading, setReloading] = useState(false)
  const [reloadError, setReloadError] = useState(false)
  const availability = useRead(endpoint + '?limit=1', listing, !base)
  const doc = useDocument(docId)
  const ai = mode === 'ai'
  const save = useSave(base?.id)
  const staleDraft =
    draft &&
    save.error instanceof ApiError &&
    ['SOURCE_CHANGED', 'INDEX_NOT_READY', 'NOT_FOUND'].includes(save.error.code)
  const source =
    doc.data?.status === 'READY' &&
    !doc.isError &&
    !staleDraft &&
    doc.data.id === docId &&
    (!ai || eligible(doc.data, availability.data?.generationFrom))
      ? doc.data
      : undefined
  const validSource =
    !docId || (!!source && (!draft || draft.expectedUpdatedAt === source.updatedAt))
  const top = useRef<HTMLDivElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const busy = save.busy || generating || reloading
  const { blocker, navigateAfterSave } = useCourseNavigation(dirty, busy)
  const saved = (id: string) => navigateAfterSave(root + '/' + id)
  const notice = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!busy && (save.error || save.uncertain || save.absent)) notice.current?.focus()
  }, [busy, save.error, save.uncertain, save.absent])
  const item = rows[index]
  const issues = rows.map((q) => errors(q, rows))
  const badTitle = !text(150).safeParse(name).success
  const first = issues.findIndex((i) => i.invalid)
  const conflict = base && save.error instanceof ApiError && save.error.status === 409
  function update(next: Editable[], at = index) {
    mark(true)
    setRows(next)
    select(at)
  }
  function move(by: number) {
    const next = rows.slice()
    next.splice(index, 1)
    next.splice(index + by, 0, item)
    update(next, index + by)
  }
  function reset(next?: Detail) {
    setBase(next)
    setName(next?.title ?? '')
    setLevel(next?.difficulty ?? 'BEGINNER')
    setRows(initialRows(next))
    choose(undefined)
    setDraft(undefined)
    validate(false)
    select(0)
    mark(false)
    save.reset()
  }
  function commit() {
    validate(true)
    if (badTitle || first !== -1) {
      if (first !== -1) select(first)
      requestAnimationFrame(() => summaryRef.current?.focus())
      return
    }
    if (!validSource || busy || save.uncertain) return
    const common = { title: name.trim(), difficulty, questions: rows.map(payload) }
    save.submit(
      base
        ? { ...common, expectedUpdatedAt: base.updatedAt }
        : draft
          ? {
              ...common,
              mode: 'ai',
              documentId: draft.documentId,
              expectedUpdatedAt: draft.expectedUpdatedAt,
              proof: draft.proof,
            }
          : { ...common, mode: 'manual', ...(docId && { documentId: docId }) },
      saved,
    )
  }
  function generated(data: Preview) {
    setDraft(data)
    setName(data.title)
    setLevel(data.difficulty)
    setRows(data.questions)
    validate(false)
    select(0)
    mark(true)
    void doc.refetch()
    requestAnimationFrame(() => top.current?.focus())
  }
  const feedback = (save.blocked || save.error || save.uncertain || save.absent) && (
    <div ref={notice} tabIndex={-1} className="space-y-2">
      {save.blocked && (
        <Alert>
          Trình duyệt chặn lưu mã yêu cầu. Hãy giữ trang này mở cho đến khi kiểm tra được kết quả.
        </Alert>
      )}
      {save.error && (
        <Alert tone="error">
          {message(save.error)}{' '}
          {conflict && (
            <Button variant="secondary" onClick={() => ask('reload')}>
              Tải bản mới
            </Button>
          )}
        </Alert>
      )}
      {(save.uncertain || save.absent) && (
        <Alert tone={save.absent ? 'info' : 'error'}>
          <p>
            {save.absent
              ? 'Chưa tìm thấy bài. Lần lưu trước vẫn có thể hoàn tất. Gửi lại sẽ dùng cùng mã và không ghi đè bài đã lưu.'
              : 'Chưa xác định lần lưu trước đã hoàn tất hay chưa. Hãy kiểm tra trước khi gửi lại.'}
          </p>
          <Button variant="secondary" busy={save.busy} onClick={() => save.submit(null, saved)}>
            Kiểm tra kết quả
          </Button>
        </Alert>
      )}
    </div>
  )
  return (
    <div className="mx-auto max-w-4xl space-y-4 [overflow-wrap:anywhere]" ref={top} tabIndex={-1}>
      <Back />
      <PageHeader
        title={base ? 'Chỉnh sửa bài kiểm tra' : draft ? 'Xem trước bản nháp' : 'Tạo bài kiểm tra'}
        description={
          draft
            ? 'Đối chiếu câu hỏi với từng đoạn nguồn. Bạn có thể sửa, thêm hoặc bỏ câu trước khi lưu.'
            : base
              ? 'Thay đổi nội dung và thứ tự câu hỏi, sau đó lưu phiên bản mới.'
              : 'Tự soạn hoặc tạo bản nháp từ tài liệu. Mỗi bài có từ 1 đến 20 câu hỏi.'
        }
      />
      {save.uncertain && feedback}
      {!base && !draft && (
        <Panel>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={ai ? 'secondary' : 'primary'}
              aria-pressed={!ai}
              disabled={busy}
              onClick={() => {
                setMode('manual')
                pick(false)
              }}
            >
              Tạo thủ công
            </Button>
            <Button
              variant={ai ? 'primary' : 'secondary'}
              aria-pressed={ai}
              disabled={busy || dirty || save.uncertain || !availability.data?.generationEnabled}
              onClick={() => {
                setMode('ai')
                pick(false)
              }}
            >
              Tạo bằng AI
            </Button>
          </div>
          {availability.isError ? (
            <Retry error={availability.error} reload={availability.refetch} />
          ) : availability.data && !availability.data.generationEnabled ? (
            <Alert>Tạo bằng AI đang tắt. Bạn vẫn có thể tự soạn bài.</Alert>
          ) : dirty ? (
            <p className="text-sm text-slate-600">Hãy lưu bài đang soạn trước khi tạo bằng AI.</p>
          ) : null}
          {!docId && (ai || picking) && (
            <Documents
              ai={ai}
              from={availability.data?.generationFrom}
              choose={(id) => {
                choose(id)
                pick(false)
              }}
            />
          )}
          {!ai && (
            <>
              {source && <DocumentSource newTab doc={source} />}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (docId) choose(undefined)
                  else pick(!picking)
                }}
              >
                {docId
                  ? 'Bỏ liên kết'
                  : picking
                    ? 'Đóng danh sách'
                    : 'Liên kết tài liệu (tùy chọn)'}
              </Button>
            </>
          )}
        </Panel>
      )}
      {base && <DocumentSource newTab doc={original?.document ?? null} />}
      {docId &&
        (doc.isPending ? (
          <LoadingState />
        ) : !validSource ? (
          <Alert tone="error">
            Nguồn không còn khả dụng hoặc đã thay đổi. Hãy chọn lại tài liệu.
          </Alert>
        ) : draft && source ? (
          <DocumentSource newTab doc={source} />
        ) : null)}
      {ai && !draft && docId && !doc.isPending && (
        <Generator
          key={docId}
          doc={source}
          choose={() => choose(undefined)}
          generated={generated}
          busy={generate}
        />
      )}
      {(!ai || draft) && (
        <fieldset className="min-w-0 space-y-4" disabled={busy || save.uncertain}>
          <Panel>
            <div className="grid gap-4 text-sm font-semibold sm:grid-cols-[1fr_12rem]">
              <div>
                <label htmlFor="quiz-title">Tên bài kiểm tra</label>
                <TextInput
                  id="quiz-title"
                  required
                  maxLength={150}
                  autoComplete="off"
                  placeholder="Ví dụ: React căn bản"
                  value={name}
                  aria-invalid={checking && badTitle}
                  onChange={(e) => {
                    mark(true)
                    setName(e.target.value)
                  }}
                />
                {checking && badTitle && (
                  <p className="text-red-700">Nhập tên từ 1 đến 150 ký tự.</p>
                )}
              </div>
              <label>
                Độ khó
                <SelectInput
                  value={difficulty}
                  onChange={(e) => {
                    mark(true)
                    setLevel(levelSchema.parse(e.target.value))
                  }}
                >
                  <Levels />
                </SelectInput>
              </label>
            </div>
          </Panel>
          <div ref={summaryRef} tabIndex={-1}>
            {checking && (first !== -1 || badTitle) && (
              <Alert tone="error">
                Chưa thể lưu. {badTitle && 'Kiểm tra tên bài. '}{' '}
                {first !== -1 && 'Hãy hoàn tất câu ' + (first + 1) + ' và các câu có dấu !'}
              </Alert>
            )}
          </div>
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 aria-live="polite" className="text-lg font-semibold">
                Câu {index + 1} / {rows.length}
              </h2>
              <Button
                variant="secondary"
                disabled={rows.length >= 20}
                onClick={() => update([...rows, empty()], rows.length)}
              >
                + Thêm câu
              </Button>
            </div>
            {rows.length > 1 && (
              <div className="flex flex-wrap gap-2" aria-label="Chọn câu hỏi">
                {rows.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={'Câu ' + (i + 1)}
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                    className={cx(
                      'min-h-11 min-w-11 rounded-lg border px-2 text-sm font-semibold',
                      i === index
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : checking && issues[i].invalid
                          ? 'border-red-400 text-red-700'
                          : 'border-slate-300 hover:bg-indigo-50',
                      focusRing,
                    )}
                  >
                    {i + 1}
                    {checking && issues[i].invalid ? ' !' : ''}
                  </button>
                ))}
              </div>
            )}
            {item.source && validSource && (
              <div className="space-y-2 rounded-lg border border-indigo-100 bg-indigo-50/60 p-4 text-sm leading-relaxed">
                <h3 className="font-semibold text-indigo-900">
                  Đoạn nguồn{item.source.page ? ' · Trang ' + item.source.page : ''}
                </h3>
                <p className="whitespace-pre-wrap">{item.source.excerpt}</p>
              </div>
            )}
            <QuestionFields
              key={index}
              q={item}
              issue={checking ? issues[index] : undefined}
              change={(v) => update(rows.map((q, i) => (i === index ? v : q)))}
            />
            {rows.length > 1 && (
              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                <Button variant="secondary" disabled={!index} onClick={() => move(-1)}>
                  Đưa lên
                </Button>
                <Button
                  variant="secondary"
                  disabled={index === rows.length - 1}
                  onClick={() => move(1)}
                >
                  Đưa xuống
                </Button>
                <Button variant="ghost" className="text-red-700" onClick={() => ask('remove')}>
                  Bỏ câu
                </Button>
              </div>
            )}
          </Panel>
          {!save.uncertain && feedback}
          <div className="flex flex-wrap justify-end gap-2">
            {draft && (
              <Button variant="secondary" onClick={() => ask('discard')}>
                Chọn lại nguồn và tạo lại
              </Button>
            )}
            <Button busy={save.busy} disabled={!validSource || !!conflict} onClick={commit}>
              {base ? 'Lưu thay đổi' : draft ? 'Xác nhận lưu bài' : 'Lưu bài kiểm tra'}
            </Button>
          </div>
        </fieldset>
      )}
      {dialog === 'remove' && (
        <ConfirmationDialog
          title={'Bỏ câu ' + (index + 1) + '?'}
          confirmLabel="Bỏ câu"
          danger
          onCancel={() => ask(undefined)}
          onConfirm={() => {
            update(
              rows.filter((_, i) => i !== index),
              Math.min(index, rows.length - 2),
            )
            ask(undefined)
          }}
        >
          Câu hỏi và lời giải sẽ bị bỏ khỏi bản nháp.
        </ConfirmationDialog>
      )}
      {dialog === 'discard' && (
        <ConfirmationDialog
          title="Bỏ bản nháp hiện tại?"
          confirmLabel="Bỏ bản nháp"
          danger
          onCancel={() => ask(undefined)}
          onConfirm={() => {
            reset()
            ask(undefined)
          }}
        >
          Mọi chỉnh sửa chưa lưu sẽ mất. Tạo lại có thể dùng thêm lượt AI.
        </ConfirmationDialog>
      )}
      {dialog === 'reload' && reload && (
        <ConfirmationDialog
          title="Tải bản mới nhất?"
          busy={reloading}
          confirmLabel="Tải bản mới"
          onCancel={() => ask(undefined)}
          onConfirm={async () => {
            setReloading(true)
            const latest = await reload()
            setReloading(false)
            setReloadError(!latest)
            if (latest) {
              reset(latest)
              ask(undefined)
            }
          }}
        >
          Các thay đổi chưa lưu sẽ bị bỏ.
          {reloadError && <Alert tone="error">Chưa tải được bản mới.</Alert>}
        </ConfirmationDialog>
      )}
      <CourseNavigationDialog blocker={blocker} busy={busy} />
    </div>
  )
}
