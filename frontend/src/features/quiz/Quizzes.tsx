import { useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import {
  Alert,
  Button,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextInput,
} from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { levelLabel, levelSchema } from '../course/course-data'
import { Pages } from '../course/CourseShared'
import { DocumentSource } from '../library/DocumentSource'
import { Levels } from '../learning-path/PathShared'
import {
  detail,
  endpoint,
  letters,
  listing,
  message,
  mutation,
  root,
  useRead,
  useRefresh,
  useScope,
  type Detail,
  type Summary,
} from './quiz-data'
import { historyUrl } from './attempt-data'
import { useStart } from './use-start'
import { StartButton, StartNotice } from './StartQuiz'
import { Back, Retry } from './Shared'

function DeleteQuiz({ quiz, done }: { quiz: Summary; done: () => void }) {
  const [open, setOpen] = useState(false)
  const sending = useRef(false)
  const account = useAccount()
  const refresh = useRefresh()
  const action = useMutation({
    ...mutation,
    mutationFn: () =>
      account.request(endpoint + '/' + quiz.id, z.undefined(), {
        method: 'DELETE',
        retryUnauthorized: false,
      }),
    onSettled: () => {
      sending.current = false
    },
  })
  return (
    <>
      <Button
        variant="ghost"
        className="text-red-700"
        onClick={() => {
          action.reset()
          setOpen(true)
        }}
      >
        Xóa
      </Button>
      {open && (
        <ConfirmationDialog
          title="Xóa bài kiểm tra?"
          danger
          confirmLabel="Xóa bài kiểm tra"
          busy={action.isPending}
          error={action.error ? message(action.error) : undefined}
          onCancel={() => setOpen(false)}
          onConfirm={() => {
            if (sending.current) return
            sending.current = true
            action.mutate(undefined, {
              onSuccess: () => {
                setOpen(false)
                done()
                void refresh()
              },
            })
          }}
        >
          Bạn sẽ xóa vĩnh viễn “{quiz.title}” và {quiz.questionCount} câu hỏi trong bài.
        </ConfirmationDialog>
      )}
    </>
  )
}
export function QuizList() {
  return <List key={useScope().join(':')} />
}
function List() {
  const start = useStart()
  const [params, setParams] = useSearchParams()
  const level = levelSchema.safeParse(params.get('level')).data
  const search = params.get('search')?.slice(0, 150).trim() ?? ''
  const page = Math.min(Math.max(Number.parseInt(params.get('page') ?? '', 10) || 1, 1), 100000)
  const filters = new URLSearchParams({
    page: String(page),
    search,
    ...(level && { difficulty: level }),
  })
  const query = useRead(endpoint + '?' + filters, listing, true, true)
  const data = query.data
  const searchRef = useRef<HTMLInputElement>(null)
  const setPage = (n: number) =>
    setParams({ page: String(n), ...(level && { level }), ...(search && { search }) })
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Bài kiểm tra" description="Quản lý các bộ câu hỏi riêng tư của bạn." />
        <div className="flex flex-wrap gap-2">
          <Link to={historyUrl} className={secondaryLinkClass}>
            Lịch sử làm bài
          </Link>
          <Link to={root + '/new'} className={primaryLinkClass}>
            + Tạo bài kiểm tra
          </Link>
        </div>
      </div>
      <StartNotice start={start} items={data?.items ?? []} />
      <Panel>
        <form
          key={params.toString()}
          className="flex flex-wrap items-end gap-3 text-sm font-medium"
          onSubmit={(e) => {
            e.preventDefault()
            const values = new FormData(e.currentTarget)
            const search = String(values.get('search')).trim()
            const level = String(values.get('level'))
            setParams({ ...(search && { search }), ...(level && { level }) })
          }}
        >
          <label className="min-w-0 flex-1 basis-56">
            Tên bài kiểm tra
            <TextInput
              type="search"
              name="search"
              ref={searchRef}
              defaultValue={search}
              maxLength={150}
              placeholder="Tìm theo tên"
            />
          </label>
          <label className="min-w-0 flex-1 basis-40 md:max-w-56">
            Độ khó
            <SelectInput name="level" defaultValue={level ?? ''}>
              <option value="">Tất cả</option>
              <Levels />
            </SelectInput>
          </label>
          <Button type="submit" variant="secondary">
            Tìm
          </Button>
        </form>
        {query.isError ? (
          <Retry error={query.error} reload={query.refetch} />
        ) : !data ? (
          <LoadingState />
        ) : (
          <>
            {!data.items.length ? (
              <EmptyState
                title={
                  search || level || page > 1
                    ? 'Không tìm thấy bài phù hợp'
                    : 'Chưa có bài kiểm tra'
                }
                description={
                  search || level || page > 1
                    ? 'Hãy thử tìm với bộ lọc khác.'
                    : 'Tự soạn câu hỏi hoặc tạo bản nháp từ tài liệu trong Thư viện.'
                }
              />
            ) : (
              <ul className="divide-y divide-slate-200 border-y border-slate-200">
                {data.items.map((q) => (
                  <li
                    key={q.id}
                    className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-4"
                  >
                    <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                      <div className="hidden rounded-xl bg-indigo-50 p-3 text-indigo-700 sm:block">
                        <LayoutIcon name="quiz" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <Link
                          to={root + '/' + q.id}
                          className={cx(
                            'text-lg font-semibold text-indigo-700 hover:underline',
                            focusRing,
                          )}
                        >
                          {q.title}
                        </Link>
                        <p className="text-sm text-slate-600">
                          {q.questionCount} câu hỏi · {levelLabel[q.difficulty]}
                        </p>
                        {q.document && (
                          <Link
                            className={cx(
                              'inline-flex min-h-10 items-center gap-2 text-sm text-indigo-700 hover:underline',
                              focusRing,
                            )}
                            to={'/app/library/' + q.document.id}
                          >
                            <LayoutIcon name="file" className="size-4" />
                            {q.document.title}
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <StartButton start={start} id={q.id} />
                      <Link className={secondaryLinkClass} to={root + '/' + q.id + '/edit'}>
                        Sửa
                      </Link>
                      <DeleteQuiz
                        quiz={q}
                        done={() => {
                          if (data.items.length === 1 && page > 1) setPage(page - 1)
                          else searchRef.current?.focus()
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Pages
              data={data.pagination}
              busy={query.isFetching}
              setPage={setPage}
              maxPage={100000}
            />
          </>
        )}
      </Panel>
    </div>
  )
}
function Question({ q, index }: { q: Detail['questions'][number]; index: number }) {
  const [show, reveal] = useState(false)
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-indigo-700">Câu {index + 1}</span>
        <span className="text-slate-600">{q.topic.label}</span>
      </div>
      <h2 className="whitespace-pre-wrap text-lg font-semibold">{q.prompt}</h2>
      <ol className="grid gap-2 md:grid-cols-2">
        {q.options.map((v, i) => (
          <li
            key={i}
            className={cx(
              'flex min-w-0 gap-3 rounded-lg border p-3 text-sm',
              show && i === q.correctIndex ? 'border-green-300 bg-green-50' : 'border-slate-200',
            )}
          >
            <strong>{letters[i]}.</strong>
            <span className="whitespace-pre-wrap">{v}</span>
          </li>
        ))}
      </ol>
      <Button variant="ghost" aria-expanded={show} onClick={() => reveal(!show)}>
        {show ? 'Ẩn đáp án' : 'Xem đáp án và lời giải'}
      </Button>
      {show && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-sm">
          <p className="font-semibold">Đáp án đúng · {letters[q.correctIndex]}</p>
          <p className="whitespace-pre-wrap leading-relaxed">{q.explanation}</p>
        </div>
      )}
    </Panel>
  )
}
export function QuizDetail() {
  return <DetailPage key={useScope().join(':') + useParams().quizId} />
}
function DetailPage() {
  const start = useStart()
  const id = z.uuid().safeParse(useParams().quizId).data
  const navigate = useNavigate()
  const query = useRead(endpoint + '/' + id, detail, !!id, true)
  const quiz = query.data
  const key = useScope().join(':')
  return (
    <div key={key + id} className="mx-auto max-w-4xl space-y-4 [overflow-wrap:anywhere]">
      <Back />
      <StartNotice start={start} items={quiz ? [quiz] : []} />
      {!id ? (
        <Alert tone="error">Đường dẫn không hợp lệ.</Alert>
      ) : query.isError ? (
        <Retry error={query.error} reload={query.refetch} />
      ) : !quiz ? (
        <LoadingState />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PageHeader
              title={quiz.title}
              description={quiz.questionCount + ' câu hỏi · ' + levelLabel[quiz.difficulty]}
            />
            <div className="flex flex-wrap gap-2">
              <StartButton start={start} id={quiz.id} />
              <Link to={root + '/' + id + '/edit'} className={secondaryLinkClass}>
                Chỉnh sửa
              </Link>
              <DeleteQuiz quiz={quiz} done={() => void navigate(root, { replace: true })} />
            </div>
          </div>
          <DocumentSource doc={quiz.document} />
          {quiz.questions.map((q, i) => (
            <Question key={q.id + quiz.updatedAt} q={q} index={i} />
          ))}
        </>
      )}
    </div>
  )
}
