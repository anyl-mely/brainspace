import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { Button } from '../../components/ui/primitives'
import { primaryLinkClass } from '../../components/ui/styles'
import { due, root, useRead, useUpdates } from './flashcard-data'

export function DueEntry() {
  useUpdates()
  const query = useRead('/flashcards/due?limit=1', due, true, true)
  const total = query.data?.pagination.total
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-white p-4 shadow-sm sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="shrink-0 rounded-xl bg-indigo-50 p-3 text-indigo-700">
          <LayoutIcon name="cards" />
        </span>
        <div>
          <h2 className="font-semibold text-slate-900">Thẻ đến hạn ôn tập</h2>
          <div aria-live="polite" className="text-sm text-slate-600">
            {query.isError ? (
              <>
                Chưa tải được số thẻ.{' '}
                <Button
                  variant="ghost"
                  busy={query.isFetching}
                  onClick={() => void query.refetch()}
                >
                  Tải lại số thẻ
                </Button>
              </>
            ) : total === undefined ? (
              'Đang đếm thẻ…'
            ) : (
              <>
                <strong className="text-lg text-indigo-700">
                  {total.toLocaleString('vi-VN')} thẻ
                </strong>
                {total === 0 && ' · Chưa có thẻ đến hạn.'}
              </>
            )}
          </div>
        </div>
      </div>
      <Link to={root + '/review'} className={primaryLinkClass}>
        Ôn tập <LayoutIcon name="chevron" className="size-4 -rotate-90" />
      </Link>
    </section>
  )
}
