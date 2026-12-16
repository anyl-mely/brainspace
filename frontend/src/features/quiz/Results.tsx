import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Alert, Button, EmptyState, LoadingState, Panel } from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { levelLabel } from '../course/course-data'
import { Pages } from '../course/CourseShared'
import {
  attemptError,
  attempts,
  denied,
  fullAttemptSchema,
  historyKey,
  historyPath,
  historySchema,
  historyUrl,
  resultKey,
  type FullResult,
  type Result,
} from './attempt-data'
import { letters, mutation, root, useScope } from './quiz-data'
import { Back } from './Shared'
import { useStart } from './use-start'

const limit = 20
const score = (data: Result) =>
  data.score.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%'
const layout = 'mx-auto max-w-4xl space-y-4 [overflow-wrap:anywhere]'
function usePrivateRead<T>(
  key: readonly unknown[],
  path: string,
  schema: z.ZodType<T>,
  refresh = true,
) {
  const account = useAccount()
  return useQuery({
    ...mutation,
    queryKey: key,
    refetchOnMount: 'always',
    refetchOnWindowFocus: refresh,
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      account.request(path, schema, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        retryUnauthorized: false,
      }),
  })
}
function Failure({ error, refresh }: { error: unknown; refresh: () => void }) {
  const auth = denied(error)
  return (
    <Alert tone="error">
      {attemptError(error)}{' '}
      <Button variant="secondary" onClick={() => (auth ? window.location.reload() : refresh())}>
        {auth ? 'Xác thực lại' : 'Thử lại'}
      </Button>
    </Alert>
  )
}
function Heading({ title }: { title: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  return (
    <h1
      tabIndex={-1}
      ref={heading}
      className="text-2xl font-bold tracking-tight text-slate-950 outline-none sm:text-3xl"
    >
      {title}
    </h1>
  )
}
function Metadata({ data }: { data: Result }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
      <span>{levelLabel[data.difficulty]}</span>
      <time dateTime={data.submittedAt}>
        Nộp lúc{' '}
        {new Date(data.submittedAt).toLocaleString('vi-VN', {
          dateStyle: 'short',
          timeStyle: 'short',
        })}
      </time>
      {data.quizId === null && (
        <span className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
          Bài kiểm tra gốc đã bị xóa
        </span>
      )}
    </div>
  )
}
export function HistoryPage() {
  const [params, setParams] = useSearchParams()
  const page = z.coerce.number().int().min(1).max(100000).catch(1).parse(params.get('page'))
  const query = usePrivateRead(
    [...historyKey(useScope()), page, limit],
    historyPath + '?page=' + page + '&limit=' + limit,
    historySchema(page, limit),
  )
  const data = query.data
  const go = (n: number) => void setParams({ page: String(n) })
  return (
    <div className={layout}>
      <Back />
      <Heading key={page} title="Lịch sử làm bài" />
      {query.isPending || query.isFetching ? (
        <LoadingState label="Đang tải lịch sử làm bài…" />
      ) : query.isError ? (
        <Failure error={query.error} refresh={() => void query.refetch()} />
      ) : (
        data &&
        (!data.pagination.total ? (
          <EmptyState
            title="Bạn chưa nộp bài nào"
            description="Sau khi nộp bài, bạn có thể xem lại đáp án và lời giải tại đây."
            action={
              <Link className={primaryLinkClass} to={root}>
                Bắt đầu làm bài
              </Link>
            }
          />
        ) : !data.items.length ? (
          <EmptyState
            title="Trang này không có lượt làm bài"
            description={'Bạn có ' + data.pagination.total + ' lượt đã nộp.'}
            action={<Button onClick={() => go(1)}>Về trang đầu</Button>}
          />
        ) : (
          <>
            <p className="text-sm text-slate-600">
              {data.pagination.total} lượt đã nộp · Mới nhất trước
            </p>
            <ol className="space-y-3">
              {data.items.map((item, i) => (
                <li key={item.id}>
                  <Panel>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="grid min-w-0 flex-1 basis-60 gap-2">
                        <h2 className="font-semibold leading-6 text-slate-900">{item.title}</h2>
                        <Metadata data={item} />
                      </div>
                      <div className="flex flex-1 basis-56 items-center justify-between gap-2 sm:grow-0">
                        <div className="shrink-0 tabular-nums">
                          <p className="text-xl font-bold text-indigo-700">{score(item)}</p>
                          <p className="text-sm text-slate-600">
                            Đúng {item.correctCount}/{item.totalQuestions}
                          </p>
                        </div>
                        <Link
                          className={cx(secondaryLinkClass, 'text-center')}
                          to={historyUrl + '/' + item.id + '/result'}
                        >
                          Xem kết quả
                          <span className="sr-only">
                            {' '}
                            lượt {(page - 1) * limit + i + 1} · {item.title}
                          </span>
                        </Link>
                      </div>
                    </div>
                  </Panel>
                </li>
              ))}
            </ol>
            {data.pagination.total > limit && (
              <Pages data={data.pagination} setPage={go} maxPage={100000} />
            )}
          </>
        ))
      )}
    </div>
  )
}
export function ResultPage() {
  const id = z.uuid().toLowerCase().safeParse(useParams().attemptId).data
  const scope = useScope()
  return (
    <div className={layout}>
      <nav
        aria-label="Điều hướng kết quả"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <Back />
        <Link to={historyUrl} className={secondaryLinkClass}>
          Lịch sử làm bài
        </Link>
      </nav>
      {id ? (
        <Detail key={scope.join(':') + id} id={id} />
      ) : (
        <Alert tone="error">Đường dẫn kết quả không hợp lệ.</Alert>
      )}
    </div>
  )
}
function Detail({ id }: { id: string }) {
  const retry = useStart('retry')
  const query = usePrivateRead(
    resultKey(useScope(), id),
    attempts + id,
    fullAttemptSchema(id),
    !retry.busy,
  )
  if (denied(retry.error))
    return <Failure error={retry.error} refresh={() => window.location.reload()} />
  if (query.isPending || query.isFetching) return <LoadingState label="Đang tải kết quả…" />
  if (query.isError) return <Failure error={query.error} refresh={() => void query.refetch()} />
  const data = query.data
  if (data.status === 'IN_PROGRESS')
    return (
      <EmptyState
        title="Bạn chưa nộp bài này"
        description="Kết quả và lời giải sẽ xuất hiện sau khi bạn nộp bài."
        action={
          <Link className={primaryLinkClass} to={historyUrl + '/' + id}>
            Quay lại làm bài
          </Link>
        }
      />
    )
  const { totalQuestions: total, correctCount: correct, unansweredCount: blank } = data
  const missed = total - correct
  return (
    <>
      <Panel>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-indigo-700">Kết quả làm bài</p>
          <Heading title={data.title} />
          <Metadata data={data} />
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center text-sm font-medium sm:grid-cols-4">
          {(
            [
              ['Điểm của bạn', score(data), 'col-span-3 bg-indigo-700 text-white sm:col-span-1'],
              ['Đúng', correct + '/' + total, 'bg-teal-50 text-teal-900'],
              ['Sai', missed - blank, 'bg-rose-50 text-rose-900'],
              ['Bỏ trống', blank, 'bg-amber-50 text-amber-950'],
            ] as const
          ).map(([label, value, style]) => (
            <div
              key={label}
              className={cx('flex flex-col justify-between gap-1 rounded-xl px-1 py-4', style)}
            >
              <dt>{label}</dt>
              <dd className="text-xl font-bold tabular-nums sm:text-2xl">{value}</dd>
            </div>
          ))}
        </dl>
        {missed ? (
          <RetrySection retry={retry} id={id} count={missed} />
        ) : (
          <p className="font-semibold text-teal-800">Bạn đã trả lời đúng tất cả các câu.</p>
        )}
      </Panel>
      <Questions questions={data.questions} />
    </>
  )
}
function RetrySection({
  retry,
  id,
  count,
}: {
  retry: ReturnType<typeof useStart>
  id: string
  count: number
}) {
  const [confirm, setConfirm] = useState(false)
  const pending = !!retry.values[id] && (!retry.busy || retry.recovering)
  return (
    <div className="space-y-3" aria-busy={retry.busy}>
      {retry.limited && (
        <Alert>
          Trình duyệt chặn lưu mã lượt luyện. Hãy giữ tab này mở để có thể kiểm tra lại.
        </Alert>
      )}
      {pending ? (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p role="status" className="font-semibold text-amber-950">
            Chưa xác nhận lượt luyện lại
          </p>
          <p className="text-sm text-amber-950">
            Yêu cầu trước có thể đã được lưu. Bạn có thể kiểm tra hoặc gửi lại cùng mã để tránh tạo
            trùng.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={retry.busy} onClick={() => retry.send(id, true)}>
              Kiểm tra lượt làm bài
            </Button>
            <Button variant="secondary" disabled={retry.busy} onClick={() => retry.send(id)}>
              Gửi lại yêu cầu
            </Button>
          </div>
          {retry.busy && <p role="status">Đang xác nhận lượt luyện…</p>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex-1 basis-56 text-sm leading-6 text-slate-600">
            Luyện lại các câu sai và bỏ trống trong lượt mới. Điểm của lượt này được giữ nguyên.
          </p>
          <Button busy={retry.busy} disabled={retry.busy} onClick={() => setConfirm(true)}>
            {retry.busy ? 'Đang mở lượt luyện…' : 'Luyện lại ' + count + ' câu chưa đúng'}
          </Button>
        </div>
      )}
      {!!retry.error && <Alert tone="error">{attemptError(retry.error)}</Alert>}
      {confirm && (
        <ConfirmationDialog
          title="Bắt đầu lượt luyện mới?"
          confirmLabel="Xác nhận luyện lại"
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false)
            retry.send(id)
          }}
        >
          Bạn sẽ làm lại {count} câu đã chọn sai hoặc bỏ trống từ kết quả này. Lượt làm bài cũ vẫn
          giữ nguyên.
        </ConfirmationDialog>
      )}
    </div>
  )
}
function Questions({ questions }: { questions: FullResult['questions'] }) {
  const [filter, setFilter] = useState('Tất cả')
  return (
    <section aria-label="Chi tiết từng câu" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
        <h2 className="text-xl font-semibold">Chi tiết từng câu</h2>
        <div
          role="group"
          aria-label="Lọc câu hỏi"
          className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1"
        >
          {['Tất cả', 'Đúng', 'Chưa đúng'].map((label) => (
            <button
              type="button"
              key={label}
              aria-pressed={filter === label}
              className={cx(
                focusRing,
                'min-h-11 rounded-lg px-2.5 text-sm font-semibold hover:text-indigo-700',
                filter === label ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600',
              )}
              onClick={() => setFilter(label)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {filter === 'Chưa đúng' && questions.every((q) => q.isCorrect) && (
        <p role="status">Không có câu nào cần luyện lại.</p>
      )}
      {filter === 'Đúng' && !questions.some((q) => q.isCorrect) && (
        <p role="status">Chưa có câu trả lời đúng.</p>
      )}
      {questions.map((q, i) => {
        if (filter !== 'Tất cả' && q.isCorrect !== (filter === 'Đúng')) return null
        const blank = q.selectedIndex === null
        return (
          <article key={q.questionKey} aria-labelledby={q.questionKey}>
            <Panel>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <h3 className="font-semibold text-slate-900" id={q.questionKey}>
                  Câu {i + 1}
                </h3>
                <span
                  className={cx(
                    'rounded-full px-2.5 py-1 text-xs font-semibold',
                    q.isCorrect
                      ? 'bg-teal-100 text-teal-900'
                      : blank
                        ? 'bg-amber-100 text-amber-950'
                        : 'bg-rose-100 text-rose-900',
                  )}
                >
                  {q.isCorrect ? 'Đúng' : blank ? 'Bỏ trống' : 'Sai'}
                </span>
                <span className="text-slate-600 sm:ml-auto">{q.topic.label}</span>
              </div>
              <p className="whitespace-pre-wrap font-semibold leading-7 text-slate-900">
                {q.prompt}
              </p>
              <ol className="grid gap-2">
                {q.options.map((value, n) => {
                  const chosen = n === q.selectedIndex
                  const correct = n === q.correctIndex
                  return (
                    <li
                      key={n}
                      className={cx(
                        'flex items-start gap-3 rounded-xl border p-3 text-sm leading-6',
                        correct
                          ? 'border-teal-300 bg-teal-50 text-teal-950'
                          : chosen
                            ? 'border-rose-300 bg-rose-50 text-rose-950'
                            : 'border-slate-200 text-slate-700',
                      )}
                    >
                      <span className="font-bold">{letters[n]}.</span>
                      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3">
                        <span className="min-w-0 flex-1 basis-48 whitespace-pre-wrap">{value}</span>
                        {(chosen || correct) && (
                          <span className="text-xs font-bold leading-6">
                            {chosen ? 'Bạn chọn' : ''}
                            {chosen && correct ? ' · ' : ''}
                            {correct ? 'Đáp án đúng' : ''}
                          </span>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
              <div className="space-y-1 rounded-lg bg-slate-50 p-4 text-sm leading-6">
                <h4 className="font-semibold text-indigo-800">Lời giải</h4>
                <p className="whitespace-pre-wrap text-slate-800">{q.explanation}</p>
              </div>
            </Panel>
          </article>
        )
      })}
    </section>
  )
}
