import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, EmptyState, LoadingState, Panel } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { AnalyticsFailure } from './AnalyticsFailure'
import { topicStatsSchema, type TopicStats } from './topic-data'

type Range = TopicStats['days']
type Result = TopicStats['items'][number]
const limit = 8
const badges = {
  INSUFFICIENT_DATA: ['Chưa đủ dữ liệu', 'bg-slate-100 text-slate-700'],
  REINFORCE: ['Cần củng cố', 'bg-orange-50 text-orange-900'],
  PRACTICE_MORE: ['Luyện thêm', 'bg-amber-50 text-amber-900'],
  GOOD: ['Kết quả tốt', 'bg-emerald-50 text-emerald-800'],
} as const
const formatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
function percent({ accuracy, classification }: Result) {
  if (accuracy === null) return 'Chưa có dữ liệu'
  const text = formatter.format(accuracy)
  if (text === '60' && classification === 'REINFORCE') return '< 60%'
  if (text === '80' && classification === 'PRACTICE_MORE') return '< 80%'
  return text + '%'
}
function Results({ items }: Pick<TopicStats, 'items'>) {
  return (
    <table className="block w-full text-left text-sm tabular-nums md:table md:table-fixed">
      <caption className="sr-only">
        Số câu đúng trên số câu đã trả lời và độ chính xác theo chủ đề
      </caption>
      <thead className="sr-only bg-slate-50 text-slate-600 md:not-sr-only">
        <tr>
          <th scope="col" className="rounded-l-lg px-3 py-3 font-medium">
            Chủ đề
          </th>
          <th scope="col" className="w-[22%] px-2 py-3 text-center font-medium">
            Đúng / Đã trả lời
          </th>
          <th scope="col" className="w-[22%] px-2 py-3 text-center font-medium">
            Độ chính xác
          </th>
          <th scope="col" className="w-40 rounded-r-lg px-2 py-3 text-center font-medium">
            Phân loại
          </th>
        </tr>
      </thead>
      <tbody className="block divide-y divide-slate-100 md:table-row-group">
        {items.map((row) => {
          const [label, tone] = badges[row.classification]
          return (
            <tr key={row.topicId} className="grid gap-2 py-4 md:table-row">
              <th
                scope="row"
                className="min-w-0 text-left font-semibold text-slate-900 md:px-3 md:py-3"
              >
                {row.label}
              </th>
              <td className="flex flex-wrap justify-between gap-x-2 text-slate-700 md:table-cell md:px-2 md:text-center">
                <span className="text-slate-600 md:hidden" aria-hidden="true">
                  Đúng / Đã trả lời
                </span>
                <span>
                  {row.correctCount} / {row.answeredCount}
                </span>
              </td>
              <td className="flex flex-wrap justify-between gap-x-2 md:table-cell md:px-2 md:text-center">
                <span className="text-slate-600 md:hidden" aria-hidden="true">
                  Độ chính xác
                </span>
                <span
                  className={
                    row.accuracy === null ? 'text-slate-600' : 'font-semibold text-slate-900'
                  }
                >
                  {percent(row)}
                </span>
              </td>
              <td className="md:py-3 md:text-center">
                <span
                  className={cx('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', tone)}
                >
                  {label}
                </span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function TopicStatsPanel() {
  const { user } = useAuth()
  const account = useAccount()
  const [days, setDays] = useState<Range>(null)
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['topic-analytics', user?.id, user?.role, days ?? 'all', page, limit],
    enabled: !!user,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    networkMode: 'always',
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) })
      if (days) params.set('days', String(days))
      return account.request(
        '/analytics/topics?' + params,
        topicStatsSchema.refine(
          (d) => d.days === days && d.pagination.page === page && d.pagination.limit === limit,
        ),
        { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), retryUnauthorized: false },
      )
    },
  })
  const pending = query.isPending || query.isFetching
  const data = query.isSuccess && query.isFetchedAfterMount && !pending ? query.data : undefined
  const total = data?.pagination.total ?? 0
  const pages = Math.ceil(total / limit)
  // A concurrent removal can invalidate the requested page. Only move backwards.
  if (data && page > 1 && page > pages) setPage(Math.max(1, pages))
  return (
    <section aria-labelledby="topic-heading">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900" id="topic-heading">
              Kết quả theo chủ đề
            </h2>
            <p className="mt-1 text-sm leading-5 text-slate-600">
              Dựa trên các câu đã trả lời. Cần ít nhất 5 mẫu để phân loại.
            </p>
          </div>
          <div
            role="group"
            aria-label="Thời gian theo chủ đề"
            className="inline-flex w-full gap-1 rounded-xl bg-slate-100 p-1 sm:w-auto"
          >
            {([null, 7, 30] as const).map((n) => {
              const label = n ? n + ' ngày' : 'Toàn bộ'
              return (
                <button
                  key={label}
                  type="button"
                  aria-label={label + ' theo chủ đề'}
                  aria-pressed={days === n}
                  className={cx(
                    focusRing,
                    'min-h-11 flex-1 whitespace-nowrap rounded-lg px-1 text-sm font-semibold hover:text-indigo-700 sm:px-4',
                    days === n ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600',
                  )}
                  onClick={() => {
                    if (n !== days) {
                      setPage(1)
                      setDays(n)
                    }
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        {pending ? (
          <LoadingState
            label={
              query.isFetched
                ? 'Đang cập nhật kết quả theo chủ đề…'
                : 'Đang tải kết quả theo chủ đề…'
            }
          />
        ) : query.isError ? (
          <AnalyticsFailure error={query.error} reload={() => void query.refetch()} />
        ) : (
          data &&
          (total === 0 ? (
            <EmptyState
              title="Chưa có chủ đề"
              description="Các chủ đề từ lộ trình, bài kiểm tra và thẻ ghi nhớ sẽ xuất hiện tại đây."
            />
          ) : (
            <>
              <Results items={data.items} />
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <p role="status" className="text-sm text-slate-600 tabular-nums">
                  {total} chủ đề · Trang {page} / {pages}
                </p>
                {pages > 1 && (
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Trang trước
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={page >= pages}
                      onClick={() => setPage(page + 1)}
                    >
                      Trang sau
                    </Button>
                  </div>
                )}
              </div>
            </>
          ))
        )}
      </Panel>
    </section>
  )
}
