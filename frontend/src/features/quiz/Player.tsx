import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Alert, Button, LoadingState, PageHeader, Panel } from '../../components/ui/primitives'
import {
  cx,
  focusRing,
  learningProgressClass,
  primaryLinkClass,
  secondaryLinkClass,
} from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { levelLabel } from '../course/course-data'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { useCourseNavigation } from '../course/course-navigation'
import {
  historyUrl,
  historyKey,
  resultKey,
  attemptError,
  attemptKey,
  attemptSchema,
  attempts,
  denied,
  useAttemptAction,
  useMarkers,
  type Player,
  type Result,
} from './attempt-data'
import { letters, mutation, post, root, useScope } from './quiz-data'
import { Back } from './Shared'

export function AttemptPage() {
  const id = z.uuid().toLowerCase().safeParse(useParams().attemptId).data
  const scope = useScope()
  return (
    <div className="mx-auto max-w-5xl space-y-4 [overflow-wrap:anywhere]">
      <Back />
      {id ? (
        <Attempt key={scope.join(':') + id} id={id} />
      ) : (
        <Alert tone="error">Đường dẫn lượt làm bài không hợp lệ.</Alert>
      )}
    </div>
  )
}
function Attempt({ id }: { id: string }) {
  const account = useAccount()
  const key = attemptKey(useScope(), id)
  const query = useQuery({
    ...mutation,
    queryKey: key,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
    queryFn: ({ signal }) =>
      account.request(attempts + id, attemptSchema(id), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        retryUnauthorized: false,
      }),
  })
  if (query.isFetching || query.isPending) return <LoadingState label="Đang tải lượt làm bài…" />
  if (query.isError)
    return (
      <Alert tone="error">
        {attemptError(query.error)}{' '}
        <Button
          variant="secondary"
          onClick={() => (denied(query.error) ? window.location.reload() : void query.refetch())}
        >
          {denied(query.error) ? 'Xác thực lại' : 'Thử lại'}
        </Button>
      </Alert>
    )
  if (query.data.status === 'SUBMITTED') return <Summary data={query.data} />
  return <Play data={query.data} />
}
function Summary({ data }: { data: Result }) {
  const { remember, values } = useMarkers('submit')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  useEffect(() => {
    if (values[data.id]) remember(data.id)
  }, [values, remember, data.id])
  return (
    <div className="mx-auto max-w-2xl">
      <Panel>
        <div className="space-y-5 py-3 text-center">
          <div
            className="mx-auto flex size-14 items-center justify-center rounded-full bg-teal-50 text-3xl text-teal-700"
            aria-hidden="true"
          >
            ✓
          </div>
          <h1 tabIndex={-1} ref={heading} className="text-2xl font-bold outline-none">
            Đã nộp bài
          </h1>
          <p className="font-medium text-slate-700">{data.title}</p>
          <div className="rounded-2xl bg-indigo-50 px-3 py-6 text-indigo-900">
            <p className="text-sm font-semibold">Điểm của bạn</p>
            <p className="mt-2 text-4xl font-bold tabular-nums">
              {data.score.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%
            </p>
            <p className="mt-3">
              Đúng {data.correctCount}/{data.totalQuestions} câu · Bỏ trống {data.unansweredCount}{' '}
              câu
            </p>
          </div>
          <p className="text-sm text-slate-600">
            Đã nộp lúc{' '}
            <time dateTime={data.submittedAt}>
              {new Date(data.submittedAt).toLocaleString('vi-VN', {
                dateStyle: 'short',
                timeStyle: 'short',
              })}
            </time>
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link className={primaryLinkClass} to={historyUrl + '/' + data.id + '/result'}>
              Xem chi tiết kết quả
            </Link>
            <Link className={secondaryLinkClass} to={historyUrl}>
              Lịch sử làm bài
            </Link>
          </div>
          <Link
            className={cx(
              focusRing,
              'inline-flex min-h-11 items-center text-sm font-semibold text-indigo-700 hover:underline',
            )}
            to={root}
          >
            Về danh sách bài kiểm tra
          </Link>
        </div>
      </Panel>
    </div>
  )
}

type Choice = { questionKey: string; selectedIndex: number | null }
function Play({ data }: { data: Player }) {
  const { id, questions, questionCount: total } = data
  const [index, show] = useState(0)
  const [answers, choose] = useState<(number | null)[]>(() => Array(total).fill(null))
  const [confirm, ask] = useState(false)
  const markers = useMarkers('submit')
  const [frozen, freeze] = useState<Choice[]>()
  const [resume, setResume] = useState(false)
  const [checking, check] = useState(false)
  const pending = !!frozen || (!!markers.values[id] && !resume)
  const account = useAccount()
  const client = useQueryClient()
  const scope = useScope()
  const key = attemptKey(scope, id)
  const action = useAttemptAction<Player | Result>()
  const answered = answers.filter((v) => v !== null).length
  const { blocker } = useCourseNavigation(!!answered || pending, action.busy)
  const heading = useRef<HTMLHeadingElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const q = questions[index]
  useEffect(() => {
    if (pending && !action.busy) feedback.current?.focus()
  }, [pending, action.busy])
  function send(input?: Choice[]) {
    if (action.busy) return
    ask(false)
    check(!input)
    if (input) {
      freeze(input)
      markers.remember(id, id)
    }
    void action.run(
      async (signal) => {
        const schema = attemptSchema(id, data)
        const receipt = input
          ? await account.request(attempts + id + '/submit', schema, {
              ...post,
              json: { answers: input },
              signal,
            })
          : await account.request(attempts + id, schema, { signal, retryUnauthorized: false })
        if (input && receipt.status !== 'SUBMITTED') throw Error('Unexpected receipt')
        return receipt
      },
      (receipt) => {
        if (receipt.status === 'SUBMITTED') {
          markers.remember(id)
          client.setQueryData(key, receipt)
          void client.invalidateQueries({ queryKey: historyKey(scope) })
          void client.invalidateQueries({ queryKey: resultKey(scope, id) })
        }
      },
    )
  }
  function select(value: number | null) {
    choose((previous) => previous.map((choice, i) => (i === index ? value : choice)))
  }
  function go(i: number) {
    show(i)
    heading.current?.focus()
  }
  const nav = <CourseNavigationDialog blocker={blocker} busy={action.busy} />
  if (pending)
    return (
      <>
        <div className="mx-auto max-w-2xl space-y-4 outline-none" ref={feedback} tabIndex={-1}>
          <Panel>
            <h1 className="text-xl font-bold">
              {denied(action.error)
                ? 'Cần xác thực lại'
                : action.busy
                  ? checking
                    ? 'Đang kiểm tra kết quả…'
                    : 'Đang nộp bài…'
                  : 'Chưa xác nhận được kết quả'}
            </h1>
            {markers.limited && (
              <Alert>Trình duyệt chặn lưu mã xác nhận. Hãy giữ tab này mở.</Alert>
            )}
            {action.busy ? (
              <LoadingState label="Vui lòng chờ máy chủ phản hồi." />
            ) : (
              <>
                {!!action.error && <Alert tone="error">{attemptError(action.error)}</Alert>}
                {denied(action.error) ? (
                  <Button onClick={() => window.location.reload()}>Xác thực lại</Button>
                ) : (
                  <>
                    <p className="text-sm leading-6 text-slate-600">
                      {checking && !action.error ? 'Máy chủ chưa ghi nhận bài nộp. ' : ''}Yêu cầu
                      trước có thể vẫn đang được xử lý. Chỉ kết quả đầu tiên được lưu.
                    </p>
                    {!frozen && (
                      <p className="text-sm text-slate-600">
                        Lựa chọn cũ không còn trong tab này. Hãy kiểm tra kết quả trước khi chọn
                        lại.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => send()}>Kiểm tra kết quả</Button>
                      {frozen ? (
                        <Button variant="secondary" onClick={() => send(frozen)}>
                          Gửi lại bài nộp
                        </Button>
                      ) : (
                        <Button variant="secondary" onClick={() => setResume(true)}>
                          Chọn lại trên cùng lượt
                        </Button>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </Panel>
        </div>
        {nav}
      </>
    )
  return (
    <>
      <PageHeader
        title={data.title}
        description={levelLabel[data.difficulty] + ' · ' + total + ' câu hỏi'}
      />
      {markers.limited && (
        <Alert>Trình duyệt chặn lưu mã xác nhận. Giữ tab này mở khi nộp bài.</Alert>
      )}
      {resume && <Alert>Nếu bài nộp trước đã được ghi nhận, kết quả đó sẽ được giữ nguyên.</Alert>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <h2 ref={heading} tabIndex={-1} className="font-semibold text-indigo-700 outline-none">
              Câu {index + 1} / {total}
            </h2>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">
              {q.topic.label}
            </span>
          </div>
          <fieldset key={q.questionKey} className="min-w-0">
            <legend className="mb-4 w-full whitespace-pre-wrap text-lg font-semibold leading-7">
              {q.prompt}
            </legend>
            <div className="grid gap-3">
              {q.options.map((value, i) => {
                const selected = answers[index] === i
                return (
                  <label
                    key={i}
                    className={cx(
                      'flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm leading-6 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600',
                      selected
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950'
                        : 'border-slate-200 hover:border-indigo-400',
                    )}
                  >
                    <span
                      className={cx(
                        'grid size-8 shrink-0 place-items-center rounded-lg font-bold',
                        selected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700',
                      )}
                    >
                      {letters[i]}
                    </span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap">{value}</span>
                    <input
                      className="size-5 shrink-0 accent-indigo-600"
                      type="radio"
                      aria-label={letters[i] + ' ' + value}
                      name="choice"
                      value={i}
                      checked={selected}
                      onChange={() => select(i)}
                    />
                  </label>
                )
              })}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 items-center justify-between gap-2 border-t border-slate-100 pt-3 min-[380px]:flex min-[380px]:flex-wrap">
            <Button variant="secondary" disabled={!index} onClick={() => go(index - 1)}>
              Câu trước
            </Button>
            <Button
              variant="ghost"
              className="max-[380px]:order-last max-[380px]:col-span-2"
              disabled={answers[index] === null}
              onClick={() => select(null)}
            >
              Xóa lựa chọn
            </Button>
            <Button
              variant="secondary"
              disabled={index === total - 1}
              onClick={() => go(index + 1)}
            >
              Câu sau
            </Button>
          </div>
        </Panel>
        <Panel>
          <h2 className="font-semibold" aria-live="polite">
            Đã trả lời {answered}/{total}
          </h2>
          <progress
            aria-label="Tiến độ làm bài"
            className={cx(learningProgressClass, 'w-full')}
            max={total}
            value={answered}
          />
          <div role="group" aria-label="Chuyển câu hỏi" className="grid grid-cols-5 gap-2">
            {questions.map(({ questionKey }, i) => (
              <button
                type="button"
                key={questionKey}
                aria-label={
                  'Câu ' + (i + 1) + (answers[i] === null ? ', chưa trả lời' : ', đã trả lời')
                }
                aria-current={i === index ? 'step' : undefined}
                onClick={() => go(i)}
                className={cx(
                  focusRing,
                  'relative min-h-11 rounded-lg border text-sm font-semibold',
                  i === index
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : answers[i] === null
                      ? 'border-slate-300 text-slate-700'
                      : 'border-indigo-200 bg-indigo-50 text-indigo-800',
                )}
              >
                {i + 1}
                {answers[i] !== null && (
                  <span className="absolute right-0.5 top-0 text-xs" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            ))}
          </div>
          <p className="text-sm text-slate-600">✓ Đã trả lời · Còn {total - answered} câu trống</p>
          <Button fullWidth onClick={() => ask(true)}>
            Nộp bài
          </Button>
          <p className="text-xs leading-5 text-slate-600">
            Lựa chọn chỉ được giữ trong trang này. Tải lại hoặc rời trang sẽ làm mất lựa chọn chưa
            nộp.
          </p>
        </Panel>
      </div>
      {confirm && (
        <ConfirmationDialog
          title="Nộp bài kiểm tra?"
          confirmLabel="Xác nhận nộp"
          onCancel={() => ask(false)}
          onConfirm={() =>
            send(
              questions.map(({ questionKey }, i) => ({ questionKey, selectedIndex: answers[i] })),
            )
          }
        >
          <p>
            Bạn đã trả lời {answered}/{total} câu. {total - answered} câu bỏ trống sẽ tính sai.
          </p>
          <p>Sau khi nộp, bạn không thể thay đổi đáp án.</p>
        </ConfirmationDialog>
      )}
      {nav}
    </>
  )
}
