import { Link } from 'react-router'

import { Alert, Button, LoadingState } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'

import {
  labels,
  libraryError,
  useTagOptions,
  useLibraryLinks,
  type DocumentInfo,
  type Tag,
} from './library-data'

export function Back() {
  return (
    <Link
      className={cx(
        'inline-flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-indigo-700 hover:underline',
        focusRing,
      )}
      to={useLibraryLinks().list}
    >
      <span aria-hidden="true">←</span> Thư viện của tôi
    </Link>
  )
}
export function Retry({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <Alert tone="error">
      {error ? libraryError(error) : 'Kiểm tra kết nối mạng.'}{' '}
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </Alert>
  )
}
export function FileBadge({ pdf }: { pdf: boolean }) {
  return (
    <span
      className={cx(
        'relative flex h-14 w-12 shrink-0 items-end justify-center rounded-lg pb-2 text-xs font-bold tracking-wide',
        pdf ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-800',
      )}
    >
      <svg viewBox="0 0 16 16" className="absolute top-0 right-0 size-4" aria-hidden="true">
        <path fill="white" d="M0 0h16v16Z" />
        <path fill="currentColor" opacity=".18" d="M0 0v11q0 5 5 5h11Z" />
      </svg>
      {pdf ? 'PDF' : 'TXT'}
    </span>
  )
}
export function State({ doc }: { doc: DocumentInfo }) {
  const style = {
    UPLOADED: 'bg-indigo-50 text-indigo-800',
    READY: 'bg-green-50 text-green-800',
    FAILED: 'bg-red-50 text-red-800',
    PROCESSING: 'bg-amber-50 text-amber-800',
  }
  return (
    <span
      className={cx(
        'inline-flex w-fit max-w-full items-center gap-2 rounded-xl px-2.5 py-1 text-xs font-semibold',
        style[doc.status],
      )}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {doc.status === 'PROCESSING'
        ? doc.indexing
          ? 'Đang lập chỉ mục AI'
          : doc.chunkCount
            ? 'Đã trích xuất, chờ lập chỉ mục'
            : 'Đang trích xuất'
        : labels[doc.status]}
    </span>
  )
}
export function Chips({ items }: { items: Tag[] }) {
  if (!items.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((t) => (
        <span
          className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700"
          key={t.id}
        >
          {t.name}
        </span>
      ))}
    </div>
  )
}
export function TagStatus({ query }: { query: ReturnType<typeof useTagOptions> }) {
  if (query.isError || query.isPaused)
    return <Retry error={query.error} retry={() => void query.refetch()} />
  if (query.isPending) return <LoadingState label="Đang tải thẻ…" />
  if (query.hasNextPage)
    return (
      <Button
        variant="ghost"
        busy={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        Xem thêm thẻ
      </Button>
    )
  return null
}
export function TagPicker({
  selected,
  setSelected,
  initial = [],
}: {
  selected: string[]
  setSelected: (ids: string[]) => void
  initial?: Tag[]
}) {
  const query = useTagOptions()
  const options = [...new Map([...initial, ...(query.data ?? [])].map((t) => [t.id, t])).values()]
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="font-semibold">Thẻ phân loại</legend>
      {query.isSuccess && !options.length && (
        <p className="font-normal text-slate-600">
          Chưa có thẻ. Bạn có thể thêm thẻ sau trong mục Quản lý thẻ.
        </p>
      )}
      <div className="flex max-h-60 flex-wrap gap-2 overflow-auto p-1">
        {options.map((t) => {
          const checked = selected.includes(t.id)
          return (
            <label
              key={t.id}
              className={cx(
                'inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 has-focus-visible:outline-2 has-focus-visible:outline-indigo-600',
                checked ? 'border-indigo-400 bg-indigo-50 text-indigo-900' : 'border-slate-200',
              )}
            >
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-indigo-600"
                checked={checked}
                disabled={!checked && selected.length >= 100}
                onChange={() =>
                  setSelected(checked ? selected.filter((id) => id !== t.id) : [...selected, t.id])
                }
              />
              {t.name}
            </label>
          )
        })}
      </div>
      <TagStatus query={query} />
    </fieldset>
  )
}
