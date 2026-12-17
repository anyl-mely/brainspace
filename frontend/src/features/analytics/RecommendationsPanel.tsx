import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { EmptyState, LoadingState, Panel } from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { AnalyticsFailure } from './AnalyticsFailure'
import { topicPercent } from './topic-data'
import { recommendationsSchema, type Recommendations } from './recommendation-data'

type WeakTopic = Recommendations['weakTopics'][number]
type Target = WeakTopic['targets'][number]
function destination(t: Target): ['quiz' | 'cards' | 'library', string, string] {
  switch (t.type) {
    case 'QUIZ_RESULT':
      return ['quiz', 'Xem kết quả và luyện lại', '/app/quiz-attempts/' + t.attemptId + '/result']
    case 'QUIZ':
      return ['quiz', 'Mở bài kiểm tra', '/app/quizzes/' + t.quizId]
    case 'FLASHCARD_DECK':
      return ['cards', 'Mở bộ thẻ', '/app/flashcards/' + t.deckId]
    case 'DOCUMENT':
      return ['library', 'Mở tài liệu', '/app/library/' + t.documentId]
  }
}

function ResourceLink({ target }: { target: Target }) {
  const [icon, label, href] = destination(target)
  return (
    <Link
      to={href}
      aria-label={label + ' ' + target.title}
      className={cx(
        focusRing,
        'group flex min-h-12 min-w-0 items-center gap-3 rounded-lg px-2 py-2 hover:bg-indigo-50',
      )}
    >
      <LayoutIcon name={icon} className="size-5 shrink-0 text-indigo-600" />
      <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
        <span className="block font-semibold text-indigo-700 group-hover:underline">{label}</span>
        <span className="mt-0.5 block text-slate-700">{target.title}</span>
      </span>
      <LayoutIcon name="chevron" className="size-4 shrink-0 -rotate-90 text-slate-500" />
    </Link>
  )
}
function TopicActions({ topic }: { topic: WeakTopic }) {
  return (
    <article
      className="grid min-w-0 items-start gap-3 border-t border-slate-100 pt-4 md:grid-cols-[2fr_3fr] md:gap-6"
      aria-labelledby={'review-' + topic.topicId}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={'review-' + topic.topicId} className="min-w-0 font-semibold text-slate-900">
            {topic.label}
          </h3>
          <span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-900">
            Cần củng cố
          </span>
        </div>
        <p className="text-sm leading-6 tabular-nums text-slate-700">
          <strong className="text-slate-900">{topicPercent(topic)}</strong> · Đúng{' '}
          {topic.correctCount}/{topic.answeredCount} câu đã trả lời
        </p>
      </div>
      {topic.targets.length ? (
        <div className="min-w-0 divide-y divide-slate-100 rounded-xl border border-slate-200 px-1">
          {topic.targets.map((target) => (
            <ResourceLink key={target.type} target={target} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-slate-600">Chưa có tài nguyên ôn tập liên quan.</p>
      )}
    </article>
  )
}
function Actions({ data }: { data: Recommendations }) {
  const { dueCards, weakTopicCount, weakTopics, hasMoreWeakTopics } = data
  if (!dueCards && !weakTopicCount)
    return (
      <EmptyState
        title="Chưa có hoạt động cần ưu tiên ôn tập"
        description="Đề xuất sẽ xuất hiện khi có thẻ đến hạn hoặc chủ đề cần củng cố với ít nhất 5 câu đã trả lời."
      />
    )
  return (
    <>
      {dueCards > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-indigo-50 p-4">
          <div className="flex items-center gap-3 text-indigo-950">
            <LayoutIcon name="cards" className="size-6 shrink-0 text-indigo-700" />
            <h3 className="font-semibold tabular-nums">{dueCards} thẻ đến hạn</h3>
          </div>
          <Link className={cx(primaryLinkClass, 'w-full sm:w-auto')} to="/app/flashcards/review">
            Ôn tập ngay
            <LayoutIcon name="chevron" className="size-4 -rotate-90" />
          </Link>
        </div>
      )}
      {hasMoreWeakTopics && (
        <p className="text-sm text-slate-600">
          Hiển thị 5 chủ đề cần củng cố có ưu tiên cao nhất trong tổng số {weakTopicCount} chủ đề.
        </p>
      )}
      {weakTopics.map((topic) => (
        <TopicActions key={topic.topicId} topic={topic} />
      ))}
      {weakTopics.some((t) => t.targets.some((r) => r.type === 'QUIZ_RESULT')) && (
        <p className="text-sm leading-5 text-slate-600">
          Tại trang kết quả, bạn có thể chọn luyện lại tất cả câu sai và câu bỏ trống của lượt đó.
        </p>
      )}
    </>
  )
}

export function RecommendationsPanel() {
  const { user } = useAuth()
  const account = useAccount()
  const query = useQuery({
    queryKey: ['review-recommendations', user?.id, user?.role],
    enabled: !!user,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    networkMode: 'always',
    queryFn: ({ signal }) =>
      account.request('/analytics/recommendations', recommendationsSchema, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        retryUnauthorized: false,
      }),
  })
  return (
    <section aria-labelledby="review-heading">
      <Panel>
        <div>
          <h2 id="review-heading" className="text-lg font-semibold text-slate-900">
            Đề xuất ôn tập
          </h2>
          <p className="mt-1 text-sm leading-5 text-slate-600">
            Dựa trên thẻ đến hạn và kết quả luyện tập toàn bộ thời gian.
          </p>
        </div>
        {query.isPending || query.isFetching || !query.isFetchedAfterMount ? (
          <LoadingState
            label={query.isFetched ? 'Đang cập nhật đề xuất ôn tập…' : 'Đang tải đề xuất ôn tập…'}
          />
        ) : query.isError ? (
          <AnalyticsFailure error={query.error} reload={() => void query.refetch()} />
        ) : (
          <Actions data={query.data} />
        )}
      </Panel>
    </section>
  )
}
