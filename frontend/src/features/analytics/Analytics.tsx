import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import {
  Alert,
  Button,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
} from '../../components/ui/primitives'
import { cx, focusRing, learningProgressClass } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { overviewSchema, type ActivityItem, type Overview } from './analytics-data'

const localTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
const percent = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%'
const tones = {
  path: 'bg-indigo-50 text-indigo-700',
  book: 'bg-sky-50 text-sky-800',
  quiz: 'bg-teal-50 text-teal-800',
  cards: 'bg-amber-50 text-amber-900',
}
type Icon = keyof typeof tones
function SymbolBox({ icon }: { icon: Icon }) {
  return (
    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', tones[icon])}>
      <LayoutIcon name={icon} className="size-5" />
    </span>
  )
}
type MetricProps = {
  icon: Icon
  title: string
  value: string
  description: string
  extra?: string
  progress?: number
  link: string
  to: string
}
function Metric({ icon, title, value, description, extra, progress, link, to }: MetricProps) {
  return (
    <article className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white px-4 pt-4 shadow-sm">
      <div className="flex items-center gap-3">
        <SymbolBox icon={icon} />
        <h2 className="text-sm font-semibold leading-5 text-slate-700">{title}</h2>
      </div>
      <p
        className={cx(
          'mt-3 flex min-h-9 items-center font-bold tracking-tight text-slate-950 tabular-nums',
          value === 'Chưa có dữ liệu' ? 'text-lg' : 'text-3xl',
        )}
      >
        {value}
      </p>
      <p className="mt-1 text-sm leading-5 text-slate-700">{description}</p>
      {progress !== undefined && (
        <progress
          aria-label={title}
          className={cx(learningProgressClass, 'mt-3 h-2 w-full')}
          max={100}
          value={progress}
        />
      )}
      {extra && <p className="mt-2 text-xs leading-5 text-slate-600">{extra}</p>}
      <div className="mt-auto pt-3">
        <Link
          className={cx(
            focusRing,
            'flex min-h-12 items-center justify-between gap-1 border-t border-slate-100 py-2 text-sm font-semibold text-indigo-700 hover:underline',
          )}
          to={to}
        >
          {link}
          <LayoutIcon name="chevron" className="size-4 shrink-0 -rotate-90" />
        </Link>
      </div>
    </article>
  )
}
function Metrics({ data }: { data: Overview }) {
  const { learningPaths: p, courses: c, quizzes: q, flashcards: f } = data
  return (
    <section aria-label="Chỉ số học tập" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric
        icon="path"
        title="Tiến độ lộ trình"
        value={percent(p.progressPercent)}
        progress={p.progressPercent}
        description={
          p.totalItems
            ? p.completedItems + ' / ' + p.totalItems + ' mục đã hoàn thành'
            : p.totalPaths
              ? 'Chưa có mục học'
              : 'Chưa có lộ trình'
        }
        extra={
          p.totalPaths
            ? 'Đã hoàn thành ' + p.completedPaths + '/' + p.totalPaths + ' lộ trình'
            : undefined
        }
        to="/app/paths"
        link="Lộ trình học tập"
      />
      <Metric
        icon="book"
        title="Tiến độ khóa học"
        value={percent(c.progressPercent)}
        progress={c.progressPercent}
        description={
          c.totalLessons
            ? c.completedLessons + ' / ' + c.totalLessons + ' bài đã hoàn thành'
            : c.totalEnrollments
              ? 'Chưa có bài học khả dụng'
              : 'Chưa ghi danh khóa học'
        }
        extra={
          c.unavailableEnrollments
            ? c.unavailableEnrollments + ' khóa không còn truy cập được'
            : c.accessibleEnrollments
              ? c.accessibleEnrollments + ' khóa có thể học'
              : undefined
        }
        to="/app/enrollments"
        link="Khóa học của tôi"
      />
      <Metric
        icon="quiz"
        title="Độ chính xác bài kiểm tra"
        value={q.accuracyPercent === null ? 'Chưa có dữ liệu' : percent(q.accuracyPercent)}
        description={
          q.answeredQuestions
            ? 'Đúng ' + q.correctAnswers + ' / ' + q.answeredQuestions + ' câu đã trả lời'
            : q.submittedAttempts
              ? 'Bạn đã bỏ trống tất cả các câu'
              : 'Chưa có lượt nộp bài'
        }
        extra={
          q.submittedAttempts
            ? q.submittedAttempts + ' lượt đã nộp · ' + q.unansweredQuestions + ' câu bỏ trống'
            : undefined
        }
        to="/app/quiz-attempts"
        link="Lịch sử làm bài"
      />
      <Metric
        icon="cards"
        title="Thẻ đến hạn"
        value={String(f.dueCards)}
        description={
          !f.totalCards
            ? 'Chưa có thẻ ghi nhớ'
            : f.dueCards
              ? 'Cần ôn trong tổng số ' + f.totalCards + ' thẻ'
              : 'Không còn thẻ đến hạn'
        }
        extra={f.totalCards && !f.dueCards ? 'Tổng cộng ' + f.totalCards + ' thẻ' : undefined}
        to={f.dueCards ? '/app/flashcards/review' : '/app/flashcards'}
        link={f.dueCards ? 'Ôn tập thẻ' : 'Thẻ ghi nhớ'}
      />
    </section>
  )
}
function destination(item: ActivityItem): [Icon, string, string] {
  switch (item.type) {
    case 'PATH_CREATED':
      return ['path', 'Đã tạo lộ trình', '/app/paths/' + item.id]
    case 'COURSE_ENROLLED':
      return ['book', 'Đã ghi danh khóa học', '/app/enrollments/' + item.courseId]
    case 'LESSON_COMPLETED':
      return [
        'book',
        'Đã hoàn thành bài học',
        '/app/enrollments/' + item.courseId + '/lessons/' + item.lessonId,
      ]
    case 'QUIZ_SUBMITTED':
      return ['quiz', 'Đã nộp bài kiểm tra', '/app/quiz-attempts/' + item.id + '/result']
    case 'FLASHCARD_REVIEWED':
      return ['cards', 'Đã ôn thẻ', '/app/flashcards/' + item.deckId]
  }
}
function Feed({ activity }: { activity: Overview['activity'] }) {
  if (!activity.items.length)
    return (
      <EmptyState
        title="Chưa có hoạt động trong khoảng thời gian này"
        description="Hoạt động sẽ xuất hiện khi bạn học hoặc luyện tập."
      />
    )
  return (
    <>
      <ol className="divide-y divide-slate-100">
        {activity.items.map((item) => {
          const [icon, label, to] = destination(item)
          return (
            <li key={item.type + item.id}>
              <Link
                to={to}
                className={cx(
                  focusRing,
                  'group flex items-center gap-3 rounded-lg py-3 hover:bg-slate-50 sm:px-2',
                )}
              >
                <SymbolBox icon={icon} />
                <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-600">{label}</p>
                    <p className="mt-1 text-sm font-semibold text-slate-900 group-hover:text-indigo-700 group-hover:underline">
                      {item.title}
                    </p>
                  </div>
                  <time
                    className="shrink-0 text-xs text-slate-600 tabular-nums sm:text-sm"
                    dateTime={item.occurredAt}
                  >
                    {localTime.format(new Date(item.occurredAt))}
                  </time>
                </div>
                <LayoutIcon name="chevron" className="size-4 shrink-0 -rotate-90 text-slate-500" />
              </Link>
            </li>
          )
        })}
      </ol>
      {activity.hasMore && (
        <p className="text-center text-sm text-slate-600">Chỉ hiển thị 20 hoạt động gần nhất.</p>
      )}
    </>
  )
}
function Failure({ error, reload }: { error: unknown; reload: () => void }) {
  const status = error instanceof ApiError ? error.status : null
  const message =
    status === 401
      ? 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'
      : status === 403
        ? 'Bạn không có quyền xem dữ liệu này.'
        : status === 409 || (error instanceof ApiError && error.code === 'INVALID_RESPONSE')
          ? 'Dữ liệu học tập chưa nhất quán. Vui lòng thử lại hoặc liên hệ hỗ trợ.'
          : status === 429
            ? 'Quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.'
            : 'Chưa thể tải dữ liệu học tập. Hãy kiểm tra kết nối.'
  return (
    <Alert tone="error">
      {message}{' '}
      {status === 401 ? (
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Xác thực lại
        </Button>
      ) : (
        status !== 403 && (
          <Button variant="secondary" onClick={reload}>
            Thử lại
          </Button>
        )
      )}
    </Alert>
  )
}
export function Analytics() {
  const { user } = useAuth()
  const account = useAccount()
  const [params, setParams] = useSearchParams()
  const days = params.getAll('days').length === 1 && params.get('days') === '30' ? 30 : 7
  const query = useQuery({
    queryKey: ['learning-analytics', user?.id, user?.role, days],
    enabled: !!user,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    networkMode: 'always',
    queryFn: ({ signal }) =>
      account.request(
        '/analytics/overview?days=' + days,
        overviewSchema.refine((o) => o.days === days),
        { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), retryUnauthorized: false },
      ),
  })
  const pending = query.isPending || query.isFetching
  const data = query.isSuccess && query.isFetchedAfterMount && !pending ? query.data : undefined
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Phân tích học tập"
          description="Tiến độ hiện tại và kết quả luyện tập từ tất cả các lượt đã nộp."
        />
        {data && (
          <p className="text-xs text-slate-600">
            Cập nhật lúc <time dateTime={data.asOf}>{localTime.format(new Date(data.asOf))}</time>
          </p>
        )}
      </div>
      {pending && (
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 motion-safe:animate-pulse"
            >
              <div className="h-10 w-10 rounded-xl bg-slate-100" />
              <div className="h-7 w-1/3 rounded bg-slate-100" />
              <div className="h-4 rounded bg-slate-100" />
              <div className="h-4 w-2/3 rounded bg-slate-100" />
              <div className="h-5 w-1/2 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      )}
      {data && <Metrics data={data} />}
      {pending && <div aria-hidden="true" className="h-20 rounded-xl bg-slate-100 sm:h-14" />}
      {data && (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            className="mt-0.5 size-5 shrink-0"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
          <p>
            <strong>Chưa có dữ liệu thời gian học</strong>
            <span className="mx-2 hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="block sm:inline">BrainSpace chưa theo dõi thời lượng học.</span>
          </p>
        </div>
      )}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Hoạt động gần đây</h2>
            <p className="mt-1 text-sm leading-5 text-slate-600">
              Khoảng thời gian chỉ áp dụng cho danh sách hoạt động.
            </p>
          </div>
          <div
            role="group"
            aria-label="Khoảng thời gian"
            className="flex gap-1 rounded-xl bg-slate-100 p-1"
          >
            {([7, 30] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === days}
                className={cx(
                  focusRing,
                  'min-h-11 rounded-lg px-4 text-sm font-semibold hover:text-indigo-700',
                  n === days ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600',
                )}
                onClick={() => {
                  if (n !== days) void setParams({ days: String(n) })
                }}
              >
                {n} ngày
              </button>
            ))}
          </div>
        </div>
        {pending ? (
          <LoadingState
            label={query.isFetched ? 'Đang cập nhật dữ liệu học tập…' : 'Đang tải dữ liệu học tập…'}
          />
        ) : query.isError ? (
          <Failure error={query.error} reload={() => void query.refetch()} />
        ) : (
          data && <Feed activity={data.activity} />
        )}
      </Panel>
    </div>
  )
}
