import { Link } from 'react-router'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { cx, focusRing } from '../../components/ui/styles'
export function DocumentSource({
  doc,
  newTab,
}: {
  newTab?: boolean
  doc: { id: string; title: string } | null
}) {
  const content = (
    <>
      <LayoutIcon
        name="file"
        className={cx('size-5', doc ? 'text-indigo-600' : 'text-slate-400')}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:flex-row sm:items-baseline">
        <span className="shrink-0 text-sm text-slate-600">Tài liệu nguồn</span>{' '}
        {doc ? (
          <span className="font-semibold text-indigo-700 group-hover:underline">{doc.title}</span>
        ) : (
          <span>Không có nguồn liên kết</span>
        )}
      </span>
      {doc && <LayoutIcon name="openLink" className="size-4 text-indigo-600" />}
    </>
  )
  const row = 'flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm'
  return doc ? (
    <Link
      to={'/app/library/' + doc.id}
      {...(newTab && {
        target: '_blank',
        rel: 'noopener noreferrer',
        title: 'Mở tài liệu trong thẻ mới',
      })}
      className={cx(
        row,
        'group border-indigo-100 bg-indigo-50/60 hover:border-indigo-300',
        focusRing,
      )}
    >
      {content}
    </Link>
  ) : (
    <div className={cx(row, 'border-slate-200 bg-slate-50 text-slate-600')}>{content}</div>
  )
}
