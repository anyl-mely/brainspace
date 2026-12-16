import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Alert, Button, LoadingState, TextArea } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import type { AuthUser } from '../auth/auth.types'
import { clearTurn, startTurn, turnScope, usePendingKey } from './pending-turn'
import {
  conversation,
  history,
  pair,
  question,
  receipt,
  source,
  tutorError,
  tutorRead,
  tutorWrite,
  useTutorKey,
  useTutorRead,
  useTutorUpdates,
  writeOptions,
  type Answer,
} from './tutor-data'

const back = (
  <Link
    to="/app/tutor"
    className={cx(
      'inline-flex min-h-10 items-center gap-2 rounded text-sm font-semibold text-indigo-700 hover:underline',
      focusRing,
    )}
  >
    ← Hội thoại của tôi
  </Link>
)
const unavailable = 'Nguồn không còn khả dụng'
export function TutorChat() {
  const id = z.uuid().safeParse(useParams().conversationId)
  const key = useTutorKey()
  if (!id.success || !key[1])
    return (
      <>
        {back}
        <Alert tone="error">Không tìm thấy hội thoại.</Alert>
      </>
    )
  return <Chat key={key.join(':') + id.data} id={id.data} scope={turnScope(key[1], id.data)} />
}
function Chat({ id, scope }: { id: string; scope: string }) {
  useTutorUpdates()
  const path = '/conversations/' + id
  const query = useTutorRead(path, conversation, true)
  const info = query.data
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 404) clearTurn(scope)
  }, [scope, query.error])
  return (
    <div className="mx-auto max-w-4xl space-y-2 [overflow-wrap:anywhere]">
      {back}
      {query.isError ? (
        <>
          <Alert tone="error">{tutorError(query.error)}</Alert>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Thử lại
          </Button>
        </>
      ) : !info || !query.isFetchedAfterMount ? (
        <LoadingState label="Đang mở hội thoại…" />
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <LayoutIcon name="ai" />
            </span>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                {info.title}
              </h1>
              {info.document && (
                <Link
                  to={'/app/library/' + info.document.id}
                  className={cx('text-sm text-indigo-700 underline underline-offset-2', focusRing)}
                >
                  {info.document.title}
                </Link>
              )}
            </div>
          </header>
          <Thread
            key={info.document?.id ?? 'lost'}
            id={id}
            scope={scope}
            doc={info.document}
            enabled={info.canSend}
          />
        </section>
      )}
    </div>
  )
}

function Thread({
  id,
  scope,
  doc,
  enabled,
}: {
  id: string
  scope: string
  doc: { id: string; title: string } | null
  enabled: boolean
}) {
  const key = useTutorKey()
  const account = useAccount()
  const client = useQueryClient()
  const path = '/conversations/' + id
  const historyPath = path + '/messages'
  const query = useInfiniteQuery({
    ...tutorRead,
    queryKey: [...key, historyPath, doc?.id],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      account.request(historyPath + (pageParam ? '?before=' + pageParam : ''), history, { signal }),
    getNextPageParam: (page) => page.nextBefore,
  })
  const [draft, setDraft] = useState('')
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState('')
  const pending = usePendingKey(scope)
  const [abandon, setAbandon] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const { user } = useAuth()
  const [confirm, setConfirm] = useState<AuthUser | null>(null)
  // AuthProvider replaces this object on every session restore. Never persist consent.
  const [consented, consent] = useState<AuthUser | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const timeline = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const lock = useRef(false)
  const latest = query.data?.pages[0]
  const items =
    query.data?.pages
      .slice()
      .reverse()
      .flatMap((p) => p.items) ?? []
  const active = doc && latest?.sourceAvailable
  const canSend = active && enabled
  const lastId = latest?.items.at(-1)?.id
  useLayoutEffect(() => {
    const el = timeline.current
    if (el && atEnd.current) el.scrollTop = el.scrollHeight
  }, [lastId])
  const send = useMutation({
    ...tutorWrite,
    mutationFn: (json: { question: string; requestKey: string; confirmProviderTransfer: true }) =>
      account.request(historyPath, pair, { ...writeOptions, json }),
  })
  const busy = checking || send.isPending
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  // An empty GET can race a commit. Every successful read (including older
  // pages, window focus and reload) must match the exact USER receipt.
  useEffect(() => {
    if (!pending || busy || !query.isSuccess || !query.isFetchedAfterMount) return
    let stale = false
    void receipt(id, pending)
      .then((expected) => {
        if (
          stale ||
          !query.data.pages.some((p) =>
            p.items.some((m) => m.sender === 'USER' && m.id === expected),
          )
        )
          return
        setDraft('')
        setProblem('')
        setAbandon(null)
        setNotice('Đã tìm thấy câu hỏi trong lịch sử.')
        clearTurn(scope, pending)
      })
      .catch(() => {
        if (!stale) setProblem('Chưa thể xác minh lượt gửi. Hãy kiểm tra lại lịch sử.')
      })
    return () => {
      stale = true
    }
  }, [pending, busy, id, scope, query.data, query.isSuccess, query.isFetchedAfterMount])
  function compose(text: string) {
    setDraft(text)
    setProblem('')
    setNotice('')
    input.current?.focus()
  }
  async function refresh() {
    await client.invalidateQueries({ queryKey: [...key, path] })
    return query.refetch()
  }
  async function checkHistory() {
    if (lock.current) return
    lock.current = true
    setChecking(true)
    try {
      await query.refetch()
    } finally {
      lock.current = false
      setChecking(false)
    }
  }
  async function submit() {
    if (lock.current || !canSend || !user || pending) return
    const parsed = question.safeParse(draft)
    if (!parsed.success) {
      setProblem('Nhập câu hỏi từ 1 đến 1.000 ký tự.')
      input.current?.focus()
      return
    }
    if (consented !== user && confirm !== user) {
      setConfirm(user)
      return
    }
    const requestKey = crypto.randomUUID()
    if (!startTurn(scope, requestKey)) return
    lock.current = true
    consent(user)
    setConfirm(null)
    setProblem('')
    setNotice('')
    try {
      await send.mutateAsync({
        question: parsed.data,
        requestKey,
        confirmProviderTransfer: true,
      })
      if (!mounted.current) {
        // The user may already be back in a new Thread with a pre-commit snapshot.
        // Let that screen reconcile its receipt, without touching its draft.
        await client.invalidateQueries({ queryKey: [...key, historyPath] })
        return
      }
      clearTurn(scope, requestKey)
      setDraft('')
      setChecking(true)
      const updated = await query.refetch()
      setNotice(updated.isError ? 'Đã lưu. Hãy tải lại lịch sử.' : 'Đã có câu trả lời.')
    } catch (error) {
      setChecking(true)
      const unknown =
        !(error instanceof ApiError) ||
        ['NETWORK_ERROR', 'INVALID_RESPONSE', 'CONFLICT', 'HTTP_ERROR'].includes(error.code) ||
        ((error.status ?? 0) >= 500 &&
          ![
            'AI_INVALID_RESPONSE',
            'AI_UNAVAILABLE',
            'SERVICE_UNAVAILABLE',
            'UPSTREAM_TIMEOUT',
          ].includes(error.code))
      if (unknown) {
        if (mounted.current) await query.refetch()
      } else {
        clearTurn(scope, requestKey)
        if (!mounted.current) return
        const retryHint = [
          'AI_INVALID_RESPONSE',
          'SERVICE_UNAVAILABLE',
          'UPSTREAM_TIMEOUT',
        ].includes(error.code)
          ? ' Thử lại sẽ tạo lượt hỏi mới và có thể dùng thêm hạn mức.'
          : ''
        setProblem(tutorError(error) + retryHint)
        if ([401, 403, 404, 409].includes(error.status ?? 0) || error.code === 'AI_UNAVAILABLE')
          await refresh()
      }
    } finally {
      send.reset()
      lock.current = false
      setChecking(false)
    }
  }
  const pendingActions = pending && !send.isPending && (
    <div className="space-y-2">
      <Alert>
        Chưa xác định lượt gửi đã được lưu hay chưa. Lượt cũ có thể vẫn đang xử lý. Hãy kiểm tra
        lịch sử hoặc tải thêm tin cũ.
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" busy={checking} onClick={() => void checkHistory()}>
          Kiểm tra lại lịch sử
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setAbandon(pending)}>
          Bỏ theo dõi lượt này
        </Button>
      </div>
      {abandon === pending && (
        <ConfirmationDialog
          tone="warning"
          title="Bỏ theo dõi lượt gửi?"
          confirmLabel="Xác nhận bỏ theo dõi"
          onCancel={() => setAbandon(null)}
          onConfirm={() => {
            clearTurn(scope, pending)
            setAbandon(null)
            setProblem('')
            setNotice('Đã bỏ theo dõi. Chỉ gửi lại nếu bạn muốn tạo một lượt mới.')
          }}
        >
          Lượt trước vẫn có thể hoàn tất. Gửi lại sẽ tạo lượt mới, có thể trùng câu trả lời và tiêu
          thêm hạn mức. Thao tác này không hủy yêu cầu trước.
        </ConfirmationDialog>
      )}
    </div>
  )
  if (query.isPending || !query.isFetchedAfterMount)
    return (
      <div className="p-4">
        <LoadingState label="Đang tải lịch sử…" />
      </div>
    )
  if (query.isError && !query.isFetchNextPageError)
    return (
      <div className="space-y-2 p-4">
        <Alert tone="error">{tutorError(query.error)}</Alert>
        {pendingActions || (
          <Button busy={busy} onClick={() => void checkHistory()}>
            Tải lại lịch sử
          </Button>
        )}
      </div>
    )
  return (
    <>
      <div
        ref={timeline}
        tabIndex={0}
        role="region"
        aria-label="Lịch sử hội thoại"
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48
        }}
        className="h-[clamp(16rem,calc(100dvh-28rem),40rem)] space-y-5 overflow-y-auto bg-slate-50/60 p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 sm:p-6"
      >
        {query.hasNextPage && (
          <div className="text-center">
            {query.isFetchNextPageError && <Alert tone="error">Chưa thể tải tin nhắn cũ.</Alert>}
            <Button
              variant="secondary"
              busy={query.isFetchingNextPage}
              onClick={() => {
                atEnd.current = false
                void query.fetchNextPage()
              }}
            >
              Tải tin nhắn cũ hơn
            </Button>
          </div>
        )}
        {!items.length && (
          <div className="mx-auto flex h-full max-w-sm flex-col items-center justify-center gap-2 text-center">
            <span className="mb-1 rounded-2xl bg-indigo-100 p-3 text-indigo-700">
              <LayoutIcon name="ai" className="size-7" />
            </span>
            <h2 className="font-semibold text-slate-900">Chưa có tin nhắn</h2>
            {canSend && (
              <p className="text-sm leading-relaxed text-slate-600">
                Hãy hỏi về một khái niệm trong tài liệu. Bạn có thể mở từng nguồn để đọc lại đoạn
                gốc.
              </p>
            )}
          </div>
        )}
        {items.map((m) =>
          m.sender === 'USER' ? (
            <article
              key={m.id}
              className="ml-auto w-fit max-w-[90%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-3 text-white"
            >
              <h2 className="mb-1 text-xs font-semibold text-indigo-100">Bạn</h2>
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{m.body}</p>
            </article>
          ) : (
            <article key={m.id} className="max-w-2xl space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-indigo-700">
                <LayoutIcon name="ai" className="size-5" />
                Gia sư AI
              </h2>
              <p className="whitespace-pre-wrap text-sm leading-6 text-slate-900">{m.body}</p>
              {m.status === 'insufficient' ? (
                <p className="text-sm text-slate-600">
                  Thử nêu tên khái niệm hoặc hỏi về một ý nhỏ hơn.
                </p>
              ) : active && m.status === 'answered' ? (
                <Sources
                  message={m}
                  path={historyPath}
                  compose={canSend && !busy && !pending ? compose : undefined}
                  refresh={refresh}
                />
              ) : (
                <p className="text-sm text-slate-600">{unavailable}</p>
              )}
            </article>
          ),
        )}
      </div>
      {!active ? (
        <div className="space-y-2 p-4">
          <Alert>
            {unavailable}. Lịch sử vẫn được giữ. Bạn có thể xóa hội thoại trong danh sách.
          </Alert>
          {pendingActions}
        </div>
      ) : !enabled ? (
        <div className="p-4">
          {pendingActions}
          <Alert>
            Gia sư AI đang tắt hoặc chưa khả dụng cho tài liệu này. Bạn vẫn có thể đọc lịch sử.
          </Alert>
        </div>
      ) : (
        <form
          className="space-y-2 border-t border-slate-200 p-3 sm:px-6 sm:py-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <div className="flex flex-wrap gap-2">
            {['Giải thích', 'Tóm tắt chủ đề', 'Cho ví dụ'].map((label) => (
              <button
                key={label}
                type="button"
                disabled={busy || !!pending}
                className={cx(
                  'min-h-9 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100',
                  focusRing,
                )}
                onClick={() => compose(label + ' ' + draft.trimStart())}
              >
                {label}
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="tutor-question" className="block text-sm font-medium text-slate-800">
              Câu hỏi
            </label>
            <TextArea
              id="tutor-question"
              ref={input}
              rows={2}
              autoComplete="off"
              placeholder="Bạn muốn tìm hiểu điều gì?"
              required
              value={draft}
              readOnly={busy || !!pending}
              onChange={(e) => {
                setDraft(e.target.value)
                setProblem('')
                setNotice('')
              }}
              aria-describedby="question-help"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              id="question-help"
              className="min-w-0 flex-1 basis-32 text-xs leading-5 text-slate-600"
            >
              {draft.trim().length}/1.000 ·{' '}
              {consented === user ? 'Đã đồng ý gửi' : 'Cần xác nhận gửi'} câu hỏi và các đoạn liên
              quan đến Google Gemini.
            </p>
            <Button type="submit" busy={busy} disabled={!!pending || !draft.trim()}>
              {problem ? 'Thử lại' : 'Gửi câu hỏi'}
            </Button>
          </div>
          {pendingActions}
          {problem && <Alert tone="error">{problem}</Alert>}
          <p role="status" className="text-sm text-indigo-800 empty:hidden">
            {checking ? 'Đang kiểm tra lịch sử…' : send.isPending ? 'Gia sư đang trả lời…' : notice}
          </p>
          {confirm && confirm === user && (
            <ConfirmationDialog
              title="Gửi đến Google Gemini?"
              scrollableBody
              confirmLabel="Đồng ý gửi"
              fallbackFocus={input}
              onCancel={() => setConfirm(null)}
              onConfirm={() => void submit()}
            >
              <p>
                Trong hội thoại này, BrainSpace gửi câu hỏi để tìm nguồn, rồi gửi câu hỏi và các
                đoạn liên quan từ “{doc.title}” để tạo câu trả lời. Lịch sử và tệp gốc không được
                gửi.
              </p>
              <p className="whitespace-pre-wrap rounded-lg bg-slate-100 p-3 [overflow-wrap:anywhere]">
                {draft.trim()}
              </p>
              <p>
                Ở gói miễn phí, Google có thể dùng dữ liệu để cải thiện sản phẩm và cho người xem
                xét. Chỉ gửi nội dung được phép, không gửi thông tin cá nhân hoặc bí mật.
              </p>
              <p>Xóa tài liệu vẫn giữ lịch sử. Bạn có thể xóa riêng hội thoại.</p>
            </ConfirmationDialog>
          )}
        </form>
      )}
    </>
  )
}

type SourceProps = {
  message: Answer
  path: string
  compose?: (text: string) => void
  refresh: () => Promise<unknown>
}
function Sources({ message, path, compose, refresh }: SourceProps) {
  const [selected, select] = useState<number>()
  return (
    <div className="space-y-2">
      {message.citations.map((c, i) => (
        <div
          key={c.chunkId}
          className="rounded-r-lg border-l-2 border-indigo-300 bg-indigo-50/70 px-3 py-2 text-sm"
        >
          <button
            type="button"
            className={cx(
              'min-h-9 text-left font-semibold text-indigo-700 underline underline-offset-2',
              focusRing,
            )}
            aria-expanded={selected === i}
            onClick={() => select(i === selected ? undefined : i)}
          >
            Nguồn {i + 1} · {c.page ? 'Trang ' + c.page : 'TXT'} ·{' '}
            {selected === i ? 'Đóng đoạn gốc' : 'Mở đoạn gốc'}
          </button>
          <blockquote className="whitespace-pre-wrap text-slate-700">“{c.quote}”</blockquote>
          {selected === i && (
            <Excerpt
              path={path + '/' + message.id + '/sources/' + (i + 1)}
              compose={compose}
              refresh={refresh}
            />
          )}
        </div>
      ))}
    </div>
  )
}
function Excerpt({ path, compose, refresh }: Omit<SourceProps, 'message'>) {
  const query = useTutorRead(path, source)
  const reload = useEffectEvent(() => void refresh())
  useEffect(() => {
    if (query.error instanceof ApiError && [401, 403, 404, 409].includes(query.error.status ?? 0))
      reload()
  }, [query.error])
  if (query.isError)
    return (
      <>
        <Alert tone="error">{tutorError(query.error)}</Alert>
        <Button variant="ghost" onClick={() => void refresh()}>
          Tải lại lịch sử
        </Button>
      </>
    )
  if (!query.data || !query.isFetchedAfterMount)
    return <LoadingState label="Đang kiểm tra nguồn…" />
  const { content, quote, suggestedQuestion } = query.data
  const i = content.indexOf(quote)
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-white p-3">
      <p className="whitespace-pre-wrap leading-6">
        {content.slice(0, i)}
        <mark>{quote}</mark>
        {content.slice(i + quote.length)}
      </p>
      {compose && (
        <Button variant="secondary" onClick={() => compose(suggestedQuestion)}>
          Giải thích đoạn này
        </Button>
      )}
    </div>
  )
}
