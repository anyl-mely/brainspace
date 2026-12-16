import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { cx, focusRing } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { Pages } from '../course/CourseShared'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { documents } from '../library/library-data'
import { normalizeLabel } from '../learning-path/path-data'
import { Back, CardFields, Receipt, Retry, TitleField } from './Shared'
import { useFilter } from './useFilter'
import {
  cardInput,
  empty,
  endpoint,
  listing,
  message,
  mutation,
  payload,
  post,
  preview,
  root,
  title,
  useCreate,
  useRead,
  useScope,
  useUpdates,
  type Editable,
  type Preview,
} from './flashcard-data'

const docSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  status: z.string(),
  updatedAt: z.iso.datetime(),
})
type Document = z.infer<typeof docSchema>
function Documents({ choose }: { choose: (id: string) => void }) {
  const filter = useFilter()
  const query = useRead('/documents?status=READY&limit=5&' + filter.params, documents)
  return (
    <div className="space-y-3">
      {filter.field('Tìm tài liệu đã sẵn sàng')}
      {query.isError ? (
        <Retry error={query.error} reload={query.refetch} />
      ) : !query.data ? (
        <LoadingState />
      ) : (
        <>
          {!query.data.items.length && (
            <p>Không có tài liệu phù hợp. Hãy kiểm tra trạng thái lập chỉ mục trong Thư viện.</p>
          )}
          {query.data.items.map((doc) => (
            <button
              key={doc.id}
              type="button"
              className={cx(
                'flex min-h-12 w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left text-sm font-medium hover:bg-indigo-50',
                focusRing,
              )}
              onClick={() => choose(doc.id)}
            >
              <span className="rounded bg-slate-100 p-1 text-xs text-slate-600">
                {doc.mimeType === 'application/pdf' ? 'PDF' : 'TXT'}
              </span>
              {doc.title}
              <span className="ml-auto text-indigo-700">Chọn</span>
            </button>
          ))}
          <Pages
            data={query.data.pagination}
            busy={query.isFetching}
            setPage={filter.setPage}
            maxPage={100000}
          />
        </>
      )}
    </div>
  )
}
function useGenerate() {
  const account = useAccount()
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const action = useMutation({
    ...mutation,
    mutationFn: async ({
      doc,
      count,
      signal,
    }: {
      doc: Document
      count: number
      signal: AbortSignal
    }) => {
      const data = await account.request(endpoint + '/generate', preview, {
        ...post,
        signal,
        json: {
          documentId: doc.id,
          count,
          expectedUpdatedAt: doc.updatedAt,
          requestKey: crypto.randomUUID(),
          confirmProviderTransfer: true,
        },
      })
      signal.throwIfAborted()
      if (
        data.documentId !== doc.id ||
        data.expectedUpdatedAt !== doc.updatedAt ||
        data.cards.length !== count
      )
        throw Error('Invalid draft')
      return data
    },
    onSettled: () => {
      controller.current = null
    },
  })
  return {
    action,
    cancel: () => controller.current?.abort(),
    start(doc: Document, count: number, success: (data: Preview) => void) {
      if (controller.current) return
      controller.current = new AbortController()
      action.mutate({ doc, count, signal: controller.current.signal }, { onSuccess: success })
    },
  }
}
export function NewDeck() {
  const location = useLocation()
  const initial = z.object({ documentId: z.uuid() }).safeParse(location.state).data?.documentId
  return <Editor key={useScope().join(':') + location.key} initial={initial} />
}
function Editor({ initial }: { initial?: string }) {
  useUpdates()
  const availability = useRead(endpoint + '?limit=1', listing)
  const [mode, setMode] = useState<'manual' | 'ai'>(initial ? 'ai' : 'manual')
  const [docId, choose] = useState(initial)
  const doc = useRead('/documents/' + docId, docSchema, !!docId, true)
  const [picking, pick] = useState(false)
  const [count, setCount] = useState('5')
  const n = Number(count)
  const validCount = Number.isInteger(n) && n >= 1 && n <= 50
  const [consent, ask] = useState<{ doc: Document; count: number }>()
  const [draft, setDraft] = useState<Preview>()
  const [name, setName] = useState('')
  const [rows, setRows] = useState<Editable[]>([])
  const [index, select] = useState(0)
  const [remove, confirmRemove] = useState(false)
  const [invalid, validate] = useState(false)
  const [notice, explain] = useState('')
  const gen = useGenerate()
  const { blocker, navigateAfterSave } = useCourseNavigation(
    !!(name || draft || rows.length),
    gen.action.isPending,
  )
  const save = useCreate((id) => navigateAfterSave(root + '/' + id))
  const busy = save.busy || gen.action.isPending
  const ai = mode === 'ai' && (!!draft || availability.data?.generationEnabled !== false)
  const selected =
    docId &&
    doc.isFetchedAfterMount &&
    !doc.isError &&
    doc.data?.id === docId &&
    doc.data.status === 'READY'
      ? doc.data
      : undefined
  const current = !!selected && (!draft || draft.expectedUpdatedAt === selected.updatedAt)
  const editing = !ai || !!draft
  const item = rows[index]
  function commit() {
    validate(true)
    explain('')
    const first = rows.findIndex((c) => !cardInput.safeParse(c).success)
    if (first !== -1) {
      select(first)
      explain('Hãy hoàn tất thẻ ' + (first + 1) + ' trước khi lưu.')
      return
    }
    if (!title.safeParse(name).success) {
      explain('Kiểm tra tên bộ thẻ.')
      return
    }
    if (draft) {
      if (!current || !rows.length) return
      const fronts = rows.map((c) => normalizeLabel(c.front).toLowerCase())
      const duplicate = fronts.findIndex((f, i) => fronts.indexOf(f) !== i)
      if (duplicate >= 0) {
        select(duplicate)
        explain('Mặt trước của thẻ ' + (duplicate + 1) + ' bị trùng. Hãy sửa lại.')
        return
      }
    }
    const common = { title: name.trim(), cards: rows.map(payload) }
    save.submit(
      draft
        ? {
            ...common,
            mode: 'ai',
            documentId: draft.documentId,
            expectedUpdatedAt: draft.expectedUpdatedAt,
            proof: draft.proof,
          }
        : { ...common, mode: 'manual', ...(selected && { documentId: selected.id }) },
    )
  }
  function generated(data: Preview) {
    setDraft(data)
    setRows(data.cards)
    setName(data.title)
    select(0)
    validate(false)
    explain('')
    void doc.refetch()
  }
  return (
    <div className="mx-auto max-w-4xl space-y-4 [overflow-wrap:anywhere]">
      <Back />
      <PageHeader
        title={draft ? 'Xem trước bộ thẻ' : 'Tạo bộ thẻ'}
        description={
          draft
            ? 'Đối chiếu từng câu trả lời với đoạn nguồn trước khi lưu. Bạn có thể sửa, thêm hoặc bỏ thẻ.'
            : 'Tự soạn thẻ hoặc tạo bản nháp từ một tài liệu trong Thư viện.'
        }
      />
      <Receipt action={save} />
      {!draft && (
        <Panel>
          <div className="flex flex-wrap gap-2">
            <Button
              variant={ai ? 'secondary' : 'primary'}
              aria-pressed={!ai}
              disabled={busy}
              onClick={() => {
                setMode('manual')
                gen.action.reset()
              }}
            >
              Tạo thủ công
            </Button>
            <Button
              variant={ai ? 'primary' : 'secondary'}
              aria-pressed={ai}
              disabled={busy || !availability.data?.generationEnabled || !!(rows.length || name)}
              onClick={() => setMode('ai')}
            >
              Tạo bằng AI
            </Button>
          </div>
          {availability.isError ? (
            <Retry error={availability.error} reload={availability.refetch} />
          ) : availability.data && !availability.data.generationEnabled ? (
            <Alert>Tạo thẻ bằng AI đang tắt. Bạn vẫn có thể tạo thủ công.</Alert>
          ) : null}
          {!ai &&
            (docId ? (
              <div className="space-y-2">
                {doc.isPending ? (
                  <LoadingState />
                ) : selected ? (
                  <p className="font-medium">Tài liệu liên kết · {selected.title}</p>
                ) : (
                  <Alert tone="error">
                    Nguồn không còn khả dụng. Hãy bỏ liên kết hoặc chọn tài liệu khác.
                  </Alert>
                )}
                <Button
                  variant="ghost"
                  disabled={busy || save.uncertain}
                  onClick={() => choose(undefined)}
                >
                  Bỏ liên kết
                </Button>
              </div>
            ) : picking ? (
              <>
                <Documents
                  choose={(id) => {
                    choose(id)
                    pick(false)
                  }}
                />
                <Button variant="ghost" onClick={() => pick(false)}>
                  Đóng danh sách
                </Button>
              </>
            ) : (
              <Button variant="ghost" disabled={busy || save.uncertain} onClick={() => pick(true)}>
                Liên kết tài liệu (tùy chọn)
              </Button>
            ))}
          {!ai && (name || rows.length > 0) ? (
            <p className="text-sm text-slate-600">
              Hãy lưu bộ thẻ hiện tại trước khi tạo một bộ khác bằng AI.
            </p>
          ) : null}
          {ai &&
            availability.data?.generationEnabled &&
            (!docId ? (
              <Documents choose={choose} />
            ) : (
              <>
                {doc.isPending ? (
                  <LoadingState />
                ) : selected ? (
                  <p className="font-semibold">{selected.title}</p>
                ) : (
                  <Alert tone="error">Tài liệu không còn sẵn sàng.</Alert>
                )}
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    choose(undefined)
                    gen.action.reset()
                  }}
                >
                  Chọn lại tài liệu
                </Button>
                <label className="block max-w-xs text-sm font-medium">
                  Số thẻ (1–50)
                  <TextInput
                    type="number"
                    min={1}
                    max={50}
                    step={1}
                    value={count}
                    disabled={busy}
                    aria-invalid={!validCount}
                    onChange={(e) => setCount(e.target.value)}
                  />
                </label>
                {validCount ? (
                  <p className="text-sm">
                    Tối đa {Math.ceil(n / 5)} lượt AI. Mỗi lượt đã gửi đều tính vào hạn mức 20 lượt
                    mỗi ngày, kể cả khi hủy hoặc gặp lỗi.
                  </p>
                ) : (
                  <Alert tone="error">Nhập số nguyên từ 1 đến 50.</Alert>
                )}
                {gen.action.isPending ? (
                  <>
                    <LoadingState
                      label={'Đang tạo ' + n + ' thẻ theo từng nhóm, tối đa 5 thẻ mỗi lượt…'}
                    />
                    <Button variant="secondary" onClick={gen.cancel}>
                      Dừng tạo thẻ
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={!selected || !validCount || busy || save.uncertain}
                    onClick={() => selected && ask({ doc: selected, count: n })}
                  >
                    Tạo bản nháp
                  </Button>
                )}
                {gen.action.isError && (
                  <Alert tone="error">
                    {gen.action.variables.signal.aborted
                      ? 'Đã dừng tạo thẻ.'
                      : message(gen.action.error)}{' '}
                    Các lượt đã gửi vẫn tính vào hạn mức.
                  </Alert>
                )}
              </>
            ))}
        </Panel>
      )}
      {consent && (
        <ConfirmationDialog
          title="Gửi dữ liệu cho Google Gemini?"
          confirmLabel="Đồng ý gửi"
          confirmDisabled={!selected || selected.updatedAt !== consent.doc.updatedAt}
          onCancel={() => ask(undefined)}
          onConfirm={() => {
            ask(undefined)
            gen.start(consent.doc, consent.count, generated)
          }}
        >
          <p>
            BrainSpace sẽ gửi các đoạn chọn lọc từ “{consent.doc.title}” và câu hỏi đã tạo trong
            cùng bản nháp cho Google Gemini để tạo {consent.count} thẻ. Các đoạn này có thể chỉ bao
            quát một phần tài liệu.
          </p>
          <p>
            Google có thể dùng dữ liệu để cải thiện dịch vụ và cho người đánh giá xem. Chỉ gửi tài
            liệu bạn được phép chia sẻ, không chứa thông tin riêng tư.
          </p>
          <p>
            Tối đa {Math.ceil(consent.count / 5)} lượt AI. Lượt đã gửi vẫn tính vào hạn mức nếu tạo
            thất bại hoặc bạn dừng.
          </p>
        </ConfirmationDialog>
      )}
      {editing && (
        <Panel>
          {draft &&
            (current ? (
              <Alert>
                Nguồn đối chiếu · {selected?.title}. AI có thể trả lời sai. Chỉ liên kết tài liệu
                với bộ thẻ được lưu.
              </Alert>
            ) : (
              <Alert tone="error">
                Nguồn đã thay đổi hoặc không còn khả dụng. Đã ẩn đoạn nguồn và khóa lưu bản nháp
                này.
                <Button variant="ghost" onClick={() => void doc.refetch()}>
                  Kiểm tra nguồn
                </Button>
              </Alert>
            ))}
          <fieldset className="min-w-0 space-y-4" disabled={busy || save.uncertain}>
            <TitleField value={name} set={setName} invalid={invalid} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                {rows.length ? 'Thẻ ' + (index + 1) + ' / ' + rows.length : 'Chưa có thẻ'}
              </h2>
              <Button
                variant="secondary"
                disabled={rows.length >= 50}
                onClick={() => {
                  select(rows.length)
                  setRows([...rows, empty])
                  validate(false)
                  explain('')
                }}
              >
                + Thêm thẻ
              </Button>
            </div>
            {!item ? (
              <p className="text-sm text-slate-600">
                {draft
                  ? 'Bản nháp AI cần ít nhất một thẻ.'
                  : 'Bạn có thể lưu bộ thẻ trống và thêm thẻ sau.'}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2" aria-label="Chọn thẻ">
                  {rows.map((c, i) => (
                    <button
                      type="button"
                      key={i}
                      aria-label={'Thẻ ' + (i + 1)}
                      aria-pressed={index === i}
                      onClick={() => select(i)}
                      className={cx(
                        'min-h-10 min-w-10 rounded-lg border px-2 text-sm font-medium',
                        index === i
                          ? 'border-indigo-700 bg-indigo-700 text-white'
                          : invalid && !cardInput.safeParse(c).success
                            ? 'border-red-500 text-red-800'
                            : 'border-slate-300 hover:bg-slate-50',
                        focusRing,
                      )}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <CardFields
                  key={index}
                  invalid={invalid}
                  value={item}
                  change={(v) => setRows(rows.map((c, i) => (i === index ? v : c)))}
                />
                {item.source && current && (
                  <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-sm">
                    <h3 className="font-semibold">
                      Đoạn nguồn gốc{item.source.page ? ' · Trang ' + item.source.page : ''}
                    </h3>
                    <p className="whitespace-pre-wrap">{item.source.excerpt}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" disabled={!index} onClick={() => select(index - 1)}>
                    Thẻ trước
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={index >= rows.length - 1}
                    onClick={() => select(index + 1)}
                  >
                    Thẻ sau
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-red-700"
                    onClick={() => confirmRemove(true)}
                  >
                    Bỏ thẻ
                  </Button>
                </div>
              </>
            )}
            {notice && <Alert tone="error">{notice}</Alert>}
            <Button
              busy={save.busy}
              disabled={(!!docId && !current) || (!!draft && !rows.length)}
              onClick={commit}
            >
              {draft ? 'Xác nhận lưu bộ thẻ' : 'Lưu bộ thẻ'}
            </Button>
          </fieldset>
        </Panel>
      )}
      {remove && (
        <ConfirmationDialog
          title="Bỏ thẻ khỏi bản nháp?"
          danger
          confirmLabel="Bỏ thẻ"
          onCancel={() => confirmRemove(false)}
          onConfirm={() => {
            setRows(rows.filter((_, i) => i !== index))
            select(Math.max(0, Math.min(index, rows.length - 2)))
            confirmRemove(false)
            explain('')
          }}
        >
          Nội dung thẻ này sẽ bị bỏ.
        </ConfirmationDialog>
      )}
      <CourseNavigationDialog blocker={blocker} busy={save.busy} />
    </div>
  )
}
