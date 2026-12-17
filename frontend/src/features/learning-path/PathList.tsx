import { Link, Navigate } from 'react-router'
import {
  Button,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextInput,
} from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass } from '../../components/ui/styles'
import { Pages } from '../course/CourseShared'
import { pathsSchema, listParams, suffix } from './path-data'
import { usePathLinks, usePathQuery } from './path-hooks'
import { DeletePath, Levels, PathInfo, PathProgress, Retry, Statuses } from './PathShared'

export function PathList() {
  const { filters, setParams, search, detail } = usePathLinks()
  const query = usePathQuery('/learning-paths' + search, pathsSchema)
  const data = query.data
  function pageParams(page: number) {
    const next = new URLSearchParams(filters)
    next.set('page', String(page))
    return listParams(next)
  }
  if (
    data &&
    query.isSuccess &&
    !query.isFetching &&
    data.pagination.page > 1 &&
    !data.items.length
  ) {
    const last = Math.max(1, Math.ceil(data.pagination.total / data.pagination.limit))
    return <Navigate replace to={'/app/paths' + suffix(pageParams(last))} />
  }
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Lộ trình học tập"
          description={
            data?.generationEnabled
              ? 'Tạo thủ công hoặc dùng AI gợi ý nhiệm vụ theo mục tiêu của bạn.'
              : 'Đặt mục tiêu và theo dõi từng nhiệm vụ của bạn.'
          }
        />
        <Link className={primaryLinkClass} to={'/app/paths/new' + search}>
          <span aria-hidden="true">＋</span> Tạo lộ trình
        </Link>
      </div>
      <Panel>
        <form
          key={search}
          className="grid items-end gap-3 text-sm font-medium sm:grid-cols-2 xl:grid-cols-[minmax(0,1.7fr)_1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault()
            const value = new FormData(e.currentTarget)
            const next = new URLSearchParams()
            value.forEach((v, key) => next.set(key, String(v)))
            setParams(listParams(next))
          }}
        >
          <label>
            Tìm theo tiêu đề
            <TextInput
              type="search"
              name="search"
              maxLength={150}
              defaultValue={filters.get('search') ?? ''}
              placeholder="Nhập tên lộ trình"
            />
          </label>
          <label>
            Trạng thái
            <SelectInput name="status" defaultValue={filters.get('status') ?? ''}>
              <option value="">Tất cả trạng thái</option>
              <Statuses />
            </SelectInput>
          </label>
          <label>
            Trình độ
            <SelectInput name="level" defaultValue={filters.get('level') ?? ''}>
              <option value="">Tất cả trình độ</option>
              <Levels />
            </SelectInput>
          </label>
          <div className="flex flex-wrap gap-1">
            <Button type="submit" variant="secondary">
              Áp dụng
            </Button>
            {!!filters.size && (
              <Button variant="ghost" onClick={() => setParams({})}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </form>
      </Panel>
      {query.isError || query.isPaused ? (
        <Retry error={query.error} retry={() => void query.refetch()} />
      ) : !data || !query.isFetchedAfterMount ? (
        <LoadingState label="Đang tải danh sách lộ trình…" />
      ) : !data.items.length ? (
        <EmptyState
          title={filters.size ? 'Không tìm thấy lộ trình' : 'Bạn chưa có lộ trình nào'}
          description={
            filters.size
              ? 'Hãy đổi từ khóa hoặc xóa bộ lọc.'
              : 'Chọn “Tạo lộ trình” để lên kế hoạch học tập đầu tiên.'
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap justify-between gap-2 text-sm text-slate-600">
            <span>{data.pagination.total} lộ trình</span>
            <span>Mới nhất trước</span>
          </div>
          <ul className="grid items-stretch gap-4 md:grid-cols-2">
            {data.items.map((path) => (
              <li key={path.id} className="min-w-0">
                <Panel className="flex h-full min-w-0 flex-col">
                  <PathInfo path={path} />
                  <div className="flex-1">
                    <h2 className="text-lg font-bold">
                      <Link
                        className={cx(
                          'rounded text-slate-900 hover:text-indigo-700 hover:underline',
                          focusRing,
                        )}
                        to={detail(path.id)}
                      >
                        {path.title}
                      </Link>
                    </h2>
                    <p className="mt-1 line-clamp-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">
                      {path.goal}
                    </p>
                  </div>
                  <PathProgress path={path} />
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2">
                    <Link
                      to={detail(path.id)}
                      aria-label={'Xem lộ trình ' + path.title}
                      className={cx(
                        'inline-flex min-h-11 items-center rounded text-sm font-semibold text-indigo-700 hover:underline',
                        focusRing,
                      )}
                    >
                      Xem chi tiết →
                    </Link>
                    <DeletePath path={path} />
                  </div>
                </Panel>
              </li>
            ))}
          </ul>
          {data.pagination.total > data.pagination.limit && (
            <Pages
              data={data.pagination}
              busy={query.isFetching}
              setPage={(page) => setParams(pageParams(page))}
            />
          )}
        </>
      )}
    </div>
  )
}
