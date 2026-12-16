import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  Alert,
  Button,
  LoadingState,
  Panel,
  SelectInput,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { cx, focusRing } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { Pages } from '../course/CourseShared'
import { levelLabel, levelSchema } from '../course/course-data'
import { documents } from '../library/library-data'
import { Levels } from '../learning-path/PathShared'
import { useFilter } from '../flashcard/useFilter'
import {
  eligible,
  endpoint,
  message,
  mutation,
  post,
  preview,
  useRead,
  type Doc,
  type Preview,
} from './quiz-data'
import { Retry } from './Shared'

type Generation = { doc: Doc; count: number; difficulty: Preview['difficulty'] }
export function Documents({
  choose,
  ai,
  from,
}: {
  ai: boolean
  from?: string
  choose: (id: string) => void
}) {
  const filter = useFilter()
  const query = useRead('/documents?status=READY&limit=5&' + filter.params, documents)
  const choices =
    query.data?.items.filter((d) => (ai ? eligible(d, from) : d.status === 'READY')) ?? []
  return (
    <div className="space-y-3">
      {filter.field('Tìm tài liệu đã sẵn sàng')}
      {query.isError ? (
        <Retry error={query.error} reload={query.refetch} />
      ) : !query.data ? (
        <LoadingState />
      ) : (
        <>
          {!choices.length && (
            <p className="text-sm">
              Chưa tìm thấy tài liệu phù hợp. Hãy lập chỉ mục tài liệu trong Thư viện.
            </p>
          )}
          {choices.map((d) => (
            <button
              type="button"
              key={d.id}
              onClick={() => choose(d.id)}
              className={cx(
                'flex min-h-12 w-full items-center gap-3 rounded-lg border border-slate-200 p-3 text-left text-sm font-medium hover:bg-indigo-50',
                focusRing,
              )}
            >
              <span className="rounded bg-slate-100 p-1 text-xs text-slate-600">
                {d.mimeType === 'application/pdf' ? 'PDF' : 'TXT'}
              </span>
              <span className="min-w-0">{d.title}</span>
              <span className="ml-auto text-indigo-700">Chọn</span>
            </button>
          ))}
          <Pages
            data={query.data.pagination}
            setPage={filter.setPage}
            busy={query.isFetching}
            maxPage={100000}
          />
        </>
      )}
    </div>
  )
}
export function Generator({
  doc,
  choose,
  generated,
  busy,
}: {
  doc?: Doc
  choose: () => void
  generated: (data: Preview) => void
  busy: (v: boolean) => void
}) {
  const account = useAccount()
  const [count, setCount] = useState('5')
  const [difficulty, setDifficulty] = useState<Preview['difficulty']>('BEGINNER')
  const [consent, ask] = useState<Generation>()
  const [cancelled, cancel] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const action = useMutation({
    ...mutation,
    mutationFn: async ({
      input,
      controller,
    }: {
      input: Generation
      controller: AbortController
    }) => {
      const { doc, count, difficulty } = input
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(310000)])
      signal.throwIfAborted()
      const data = await account.request(endpoint + '/generate', preview, {
        ...post,
        signal,
        json: {
          documentId: doc.id,
          expectedUpdatedAt: doc.updatedAt,
          difficulty,
          count,
          confirmProviderTransfer: true,
          requestKey: crypto.randomUUID(),
        },
      })
      signal.throwIfAborted()
      if (
        data.documentId !== doc.id ||
        data.expectedUpdatedAt !== doc.updatedAt ||
        data.questions.length !== count ||
        data.difficulty !== difficulty
      )
        throw new ApiError('Invalid draft', { code: 'AI_INVALID_RESPONSE' })
      return data
    },
    onSettled: () => {
      active.current = null
    },
  })
  function start(input: Generation) {
    if (active.current || input.doc.updatedAt !== doc?.updatedAt || input.doc.id !== doc.id) return
    const controller = new AbortController()
    active.current = controller
    ask(undefined)
    cancel(false)
    busy(true)
    action.mutate(
      { input, controller },
      {
        onSuccess: (data) => {
          if (!controller.signal.aborted) generated(data)
        },
        onSettled: () => busy(false),
      },
    )
  }
  const n = Number(count)
  const valid = Number.isInteger(n) && n >= 1 && n <= 20
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {doc ? <strong>{doc.title}</strong> : <Alert tone="error">Nguồn không còn sẵn sàng.</Alert>}
        <Button variant="ghost" disabled={action.isPending} onClick={choose}>
          Chọn lại tài liệu
        </Button>
      </div>
      <div className="grid gap-3 text-sm font-medium sm:grid-cols-2">
        <label>
          Số câu hỏi (1–20)
          <TextInput
            type="number"
            min={1}
            max={20}
            step={1}
            aria-invalid={!valid}
            disabled={action.isPending}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </label>
        <label>
          Độ khó
          <SelectInput
            value={difficulty}
            disabled={action.isPending}
            onChange={(e) => setDifficulty(levelSchema.parse(e.target.value))}
          >
            <Levels />
          </SelectInput>
        </label>
      </div>
      {valid ? (
        <p className="text-sm text-slate-600">
          Tối đa {Math.ceil(n / 2)} lượt AI. Mỗi lượt tạo tối đa 2 câu và được tính vào hạn mức 20
          lượt mỗi ngày.
        </p>
      ) : (
        <Alert tone="error">Nhập số nguyên từ 1 đến 20.</Alert>
      )}
      {action.isPending ? (
        <>
          <LoadingState label="Đang tạo từng nhóm câu hỏi…" />
          <Button
            variant="secondary"
            onClick={() => {
              cancel(true)
              active.current?.abort()
            }}
          >
            Dừng tạo
          </Button>
        </>
      ) : (
        <>
          {cancelled ? (
            <Alert>Đã dừng. Lượt đã gửi vẫn có thể tính vào hạn mức.</Alert>
          ) : action.error ? (
            <Alert tone="error">
              {action.error.name === 'TimeoutError'
                ? 'Đã hết thời gian tạo câu hỏi.'
                : message(action.error)}{' '}
              Tạo lại có thể dùng thêm lượt AI.
            </Alert>
          ) : null}
          <Button
            disabled={!doc || !valid}
            onClick={() => doc && ask({ doc, count: n, difficulty })}
          >
            {action.error ? 'Tạo lại bản nháp' : 'Tạo bản nháp'}
          </Button>
        </>
      )}
      {consent && (
        <ConfirmationDialog
          title="Gửi đoạn tài liệu đến Google Gemini?"
          confirmLabel="Đồng ý gửi"
          onCancel={() => ask(undefined)}
          confirmDisabled={doc?.updatedAt !== consent.doc.updatedAt}
          onConfirm={() => start(consent)}
        >
          <p>
            Google Gemini sẽ nhận một số đoạn được chọn từ “{consent.doc.title}” để tạo{' '}
            {consent.count} câu ở mức {levelLabel[consent.difficulty]}. Các tài liệu khác trong Thư
            viện được giữ riêng.
          </p>
          <p>
            Tối đa {Math.ceil(consent.count / 2)} lượt AI. Lượt đã gửi vẫn tính vào hạn mức khi dừng
            hoặc gặp lỗi. Thử lại có thể dùng thêm lượt.
          </p>
          {doc?.updatedAt !== consent.doc.updatedAt && (
            <p>Nguồn đã thay đổi. Hãy hủy và chọn lại.</p>
          )}
        </ConfirmationDialog>
      )}
    </Panel>
  )
}
