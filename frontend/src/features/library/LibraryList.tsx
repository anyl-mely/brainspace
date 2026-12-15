import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import {
  Button,
  Alert,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
  TextInput,
  SelectInput,
} from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { Pages } from '../course/CourseShared'
import {
  documents,
  fileSize,
  labels,
  needsExtraction,
  stamp,
  statuses,
  useLibraryLinks,
  useLibraryQuery,
  useTagOptions,
} from './library-data'
import { Chips, FileBadge, Retry, State, TagStatus } from './LibraryShared'

function Filters() {
  const { suffix, filters, setParams } = useLibraryLinks()
  const options = useTagOptions()
  const selected = filters.get('tagId') ?? ''
  const [expanded, setExpanded] = useState(false)
  const count = ['tagId', 'type', 'status'].filter((key) => filters.has(key)).length
  return (
    <Panel>
      <form
        key={suffix}
        className="grid items-end gap-3 text-sm font-medium sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault()
          const next = new URLSearchParams()
          new FormData(e.currentTarget).forEach((v, k) => next.set(k, String(v)))
          setParams(next)
        }}
      >
        <label className="min-w-0">
          Tìm theo tiêu đề
          <TextInput
            type="search"
            placeholder="Nhập tên tài liệu"
            maxLength={150}
            name="search"
            defaultValue={filters.get('search') ?? ''}
          />
        </label>
        <div
          id="document-filters"
          className={cx('sm:contents', expanded ? 'grid gap-3' : 'hidden')}
        >
          <label className="min-w-0">
            Thẻ phân loại
            <SelectInput name="tagId" defaultValue={selected}>
              <option value="">Tất cả thẻ</option>
              {selected && !options.data?.some((t) => t.id === selected) && (
                <option value={selected}>Thẻ đã chọn</option>
              )}
              {options.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="min-w-0">
            Loại tệp
            <SelectInput name="type" defaultValue={filters.get('type') ?? ''}>
              <option value="">Tất cả</option>
              <option value="pdf">PDF</option>
              <option value="txt">TXT</option>
            </SelectInput>
          </label>
          <label className="min-w-0">
            Trạng thái
            <SelectInput name="status" defaultValue={filters.get('status') ?? ''}>
              <option value="">Tất cả</option>
              {statuses.options.map((s) => (
                <option key={s} value={s}>
                  {labels[s]}
                </option>
              ))}
            </SelectInput>
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            className="sm:hidden"
            aria-controls="document-filters"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Thu gọn' : 'Bộ lọc'}
            {count ? ' (' + count + ')' : ''}
          </Button>
          <Button type="submit" className="grow" variant="secondary">
            Áp dụng
          </Button>
        </div>
      </form>
      <TagStatus query={options} />
    </Panel>
  )
}

export function LibraryList() {
  const { filters, suffix, to, setParams } = useLibraryLinks()
  const location = useLocation()
  const query = useLibraryQuery('/documents' + suffix, documents, (page) =>
    page.items.some(needsExtraction),
  )
  const data = query.isFetchedAfterMount ? query.data : undefined
  const filtered = [...filters.keys()].some((k) => k !== 'page')
  function changePage(page: number) {
    const next = new URLSearchParams(filters)
    next.set('page', String(page))
    setParams(next)
  }
  if (data && query.isSuccess && data.pagination.page > 1 && !data.items.length) {
    const next = new URLSearchParams(filters)
    const last = Math.ceil(data.pagination.total / data.pagination.limit)
    if (last > 1) next.set('page', String(last))
    else next.delete('page')
    return <Navigate replace to={'/app/library?' + next} />
  }
  return (
    <div className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageHeader title="Thư viện kiến thức" description="Tài liệu học tập riêng tư của bạn." />
        <div className="flex flex-wrap gap-2">
          <Link className={secondaryLinkClass} to={to('tags')}>
            Quản lý thẻ
          </Link>
          <Link className={primaryLinkClass} to={to('upload')}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 16V3m-5 5 5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4" />
            </svg>
            Tải tài liệu lên
          </Link>
        </div>
      </div>
      {location.state?.cleanupPending && (
        <Alert>Đã chặn truy cập tài liệu. Hệ thống sẽ tự thử lại việc dọn tệp.</Alert>
      )}
      <Filters />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">
          Tài liệu{data && !query.isError ? ' (' + data.pagination.total + ')' : ''}
        </h2>
        {filtered ? (
          <Button variant="ghost" onClick={() => setParams(new URLSearchParams())}>
            Xóa bộ lọc
          </Button>
        ) : (
          <span className="text-sm text-slate-600">Mới nhất trước</span>
        )}
      </div>
      {query.isError || query.isPaused ? (
        <Retry error={query.error} retry={() => void query.refetch()} />
      ) : !data ? (
        <LoadingState label="Đang tải tài liệu…" />
      ) : !data.items.length ? (
        <EmptyState
          title={filtered ? 'Không tìm thấy tài liệu' : 'Thư viện của bạn còn trống'}
          description={
            filtered
              ? 'Thử đổi từ khóa hoặc xóa bộ lọc.'
              : 'Tải lên tệp PDF hoặc TXT đầu tiên để bắt đầu.'
          }
        />
      ) : (
        <>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.items.map((doc) => (
              <li key={doc.id}>
                <Link
                  className={cx(
                    'group flex items-start gap-3 rounded-xl p-4 transition-colors hover:bg-slate-50 sm:items-center sm:gap-5 sm:p-5',
                    focusRing,
                  )}
                  to={to(doc.id)}
                >
                  <FileBadge pdf={doc.mimeType === 'application/pdf'} />
                  <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 space-y-2">
                      <h3 className="font-semibold text-slate-900 group-hover:text-indigo-700">
                        {doc.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-slate-600">
                        {fileSize(doc.sizeBytes)} · Tải lên {stamp(doc.createdAt)}
                        {doc.createdAt !== doc.updatedAt
                          ? ' · Cập nhật ' + stamp(doc.updatedAt)
                          : ''}
                      </p>
                      <Chips items={doc.tags} />
                    </div>
                    <div className="min-w-0 md:max-w-52 md:shrink-0">
                      <State doc={doc} />
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="text-xl text-slate-400 group-hover:text-indigo-700"
                  >
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Pages data={data.pagination} setPage={changePage} maxPage={100000} />
        </>
      )}
    </div>
  )
}
