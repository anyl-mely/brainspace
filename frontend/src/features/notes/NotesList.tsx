import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { Button, EmptyState, LoadingState, PageHeader } from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { Pages } from '../course/CourseShared'
import { stamp } from '../library/library-data'
import { DeleteNote, NoteRetry } from './NoteDialogs'
import { notes, type Summary, useNoteChange, useNotesKey, useNotesQuery } from './notes-data'

export function NotesList() {
  return <List key={useNotesKey().join(':')} />
}
function List() {
  const [params, setParams] = useSearchParams()
  const value = params.get('page') ?? ''
  const page = /^[1-9]\d{0,5}$/.test(value) && Number(value) <= 100000 ? Number(value) : 1
  const setPage = (p: number) => setParams(p === 1 ? {} : { page: String(p) })
  const query = useNotesQuery('/notes?page=' + page + '&limit=20', notes)
  const change = useNoteChange()
  const [selected, select] = useState<Summary | null>(null)
  const data = query.data
  if (data && query.isFetchedAfterMount && !query.isError && page > 1 && !data.items.length) {
    const last = Math.max(1, Math.ceil(data.pagination.total / data.pagination.limit))
    return <Navigate replace to={last === 1 ? '/app/notes' : '?page=' + last} />
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Ghi chú của tôi"
          description="Ghi lại ý chính và liên kết với tài liệu trong thư viện."
        />
        <Link to="/app/notes/new" className={primaryLinkClass}>
          <span aria-hidden="true" className="text-xl leading-none">
            +
          </span>
          Tạo ghi chú
        </Link>
      </div>
      {query.isError ? (
        <NoteRetry error={query.error} retry={() => void query.refetch()} />
      ) : !data || !query.isFetchedAfterMount ? (
        <LoadingState label="Đang tải ghi chú…" />
      ) : !data.items.length ? (
        <EmptyState
          title="Bạn chưa có ghi chú nào"
          description="Chọn Tạo ghi chú để bắt đầu viết bằng Markdown."
        />
      ) : (
        <div>
          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white shadow-sm">
            {data.items.map((item) => {
              const to = '/app/notes/' + item.id
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5"
                >
                  <div className="hidden size-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 sm:flex">
                    <LayoutIcon name="note" className="size-6" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                    <Link
                      className={cx(
                        focusRing,
                        'rounded font-semibold text-indigo-700 hover:underline',
                      )}
                      to={to}
                    >
                      {item.title}
                    </Link>
                    <p className="text-sm text-slate-700">
                      {item.document?.title ?? 'Không liên kết tài liệu'}
                    </p>
                    <p className="text-xs text-slate-600">
                      Cập nhật <time dateTime={item.updatedAt}>{stamp(item.updatedAt)}</time>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link to={to} aria-label={'Sửa ' + item.title} className={secondaryLinkClass}>
                      Sửa
                    </Link>
                    <Button
                      variant="secondary"
                      className="text-red-700"
                      aria-label={'Xóa ' + item.title}
                      onClick={() => select(item)}
                    >
                      Xóa
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
          <Pages
            data={data.pagination}
            setPage={setPage}
            busy={query.isFetching}
            maxPage={100000}
          />
        </div>
      )}
      {selected && (
        <DeleteNote
          item={selected}
          change={change}
          close={() => select(null)}
          removed={() => select(null)}
        />
      )}
    </div>
  )
}
