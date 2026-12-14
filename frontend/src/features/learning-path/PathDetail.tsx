import { useRef, useState } from 'react'
import { Link } from 'react-router'
import {
  Alert,
  Button,
  EmptyState,
  PageHeader,
  Panel,
  SelectInput,
} from '../../components/ui/primitives'
import { cx, secondaryLinkClass } from '../../components/ui/styles'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { ItemEditor } from './ItemEditor'
import { DeletePath, PathInfo, PathProgress, ReadPath, Statuses } from './PathShared'
import { itemSchema, type PathItem, type PathWithItems } from './path-data'
import { usePathMutation, usePathLinks, pathError } from './path-hooks'

export function PathDetail() {
  return <ReadPath>{(path) => <PathContent path={path} />}</ReadPath>
}

function PathContent({ path }: { path: PathWithItems }) {
  const [editor, setEditor] = useState<PathItem | 'new' | null>(null)
  const [deleting, setDeleting] = useState<PathItem | null>(null)
  const [message, setMessage] = useState('')
  const add = useRef<HTMLButtonElement>(null)
  const focusAfter = useRef<HTMLElement | null>(null)
  const mutation = usePathMutation()
  const { search } = usePathLinks()
  const locked = !!editor || mutation.isPending
  function edit(target: PathItem | 'new', button: HTMLElement) {
    focusAfter.current = button
    mutation.reset()
    setMessage('')
    setEditor(target)
  }
  function close() {
    setEditor(null)
    requestAnimationFrame(() => focusAfter.current?.focus())
  }
  function move(index: number, delta: number, trigger: HTMLButtonElement) {
    if (locked) return
    const ids = path.items.map((i) => i.id)
    const to = index + delta
    if (to < 0 || to >= ids.length) return
    const current = ids[index]
    ids[index] = ids[to]
    ids[to] = current
    setMessage('')
    mutation.mutate(
      {
        path: '/learning-paths/' + path.id + '/items/reorder',
        method: 'PATCH',
        json: { orderedIds: ids },
      },
      {
        onSuccess: () => {
          setMessage('Đã chuyển nhiệm vụ đến vị trí ' + (to + 1) + '.')
          if (document.activeElement === document.body) trigger.focus()
        },
      },
    )
  }
  return (
    <>
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64 space-y-3">
            <PathInfo path={path} />
            <PageHeader title={path.title} />
          </div>
          <div className="flex flex-wrap gap-1">
            <Link to={'/app/paths/' + path.id + '/edit' + search} className={secondaryLinkClass}>
              Chỉnh sửa
            </Link>
            <DeletePath path={path} goBack disabled={locked} />
          </div>
        </div>
        <p className="whitespace-pre-line text-slate-700">{path.goal}</p>
        <PathProgress path={path} />
      </Panel>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <h2 className="text-xl font-bold">Nhiệm vụ ({path.total})</h2>
        <Button ref={add} disabled={locked} onClick={(e) => edit('new', e.currentTarget)}>
          <span aria-hidden="true">＋</span> Thêm nhiệm vụ
        </Button>
      </div>
      {editor === 'new' && <ItemEditor pathId={path.id} close={close} />}
      {editor && editor !== 'new' && !path.items.some((item) => item.id === editor.id) && (
        <Alert tone="error">
          Nhiệm vụ đang sửa đã bị xóa.{' '}
          <Button variant="secondary" onClick={close}>
            Đóng
          </Button>
        </Alert>
      )}
      {!path.items.length && !editor && (
        <EmptyState
          title="Chưa có nhiệm vụ"
          description="Thêm nhiệm vụ đầu tiên để bắt đầu theo dõi tiến độ."
        />
      )}
      {mutation.error && !deleting && <Alert tone="error">{pathError(mutation.error)}</Alert>}
      <span className="sr-only" role="status">
        {mutation.isPending ? 'Đang cập nhật…' : message}
      </span>
      <ol aria-label="Nhiệm vụ học tập" className="space-y-3">
        {path.items.map((item, index) => (
          <li key={item.id} className="space-y-3">
            <article
              className="grid min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:grid-cols-[minmax(0,1fr)_auto]"
              aria-label={item.title}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cx(
                    'grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold',
                    item.status === 'COMPLETED'
                      ? 'bg-green-100 text-green-800'
                      : 'bg-indigo-50 text-indigo-700',
                  )}
                >
                  {item.status === 'COMPLETED' ? '✓' : index + 1}
                </span>
                <div className="min-w-0 space-y-1">
                  <h3 className="font-semibold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600">
                    <span className="font-medium text-indigo-700">{item.topic.label}</span> ·{' '}
                    {item.estimatedMinutes} phút
                  </p>
                  {item.description && (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {item.description}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <SelectInput
                  aria-label={'Trạng thái ' + item.title}
                  className="mt-0 min-w-0 sm:w-auto"
                  value={item.status}
                  disabled={locked}
                  onChange={(e) => {
                    setMessage('')
                    mutation.mutate(
                      {
                        method: 'PATCH',
                        path: '/learning-path-items/' + item.id,
                        json: { status: e.target.value },
                        schema: itemSchema,
                      },
                      { onSuccess: () => setMessage('Đã cập nhật tiến độ.') },
                    )
                  }}
                >
                  <Statuses />
                </SelectInput>
                <div className="flex flex-wrap items-center gap-1">
                  {[-1, 1].map((delta) => {
                    const label = delta < 0 ? 'Chuyển lên' : 'Chuyển xuống'
                    const edge = index + delta < 0 || index + delta >= path.items.length
                    return (
                      <Button
                        key={delta}
                        variant="secondary"
                        className="w-11 px-0 text-lg aria-disabled:opacity-40"
                        aria-label={label + ': ' + item.title}
                        title={label}
                        aria-disabled={locked || edge}
                        onClick={(event) => move(index, delta, event.currentTarget)}
                      >
                        {delta < 0 ? '↑' : '↓'}
                      </Button>
                    )
                  })}
                  <Button
                    variant="ghost"
                    disabled={locked}
                    className="px-2"
                    aria-label={'Sửa nhiệm vụ ' + item.title}
                    onClick={(e) => edit(item, e.currentTarget)}
                  >
                    Sửa
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={locked}
                    className="px-2 text-red-700 enabled:hover:bg-red-50"
                    aria-label={'Xóa nhiệm vụ ' + item.title}
                    onClick={() => {
                      mutation.reset()
                      setMessage('')
                      setDeleting(item)
                    }}
                  >
                    Xóa
                  </Button>
                </div>
              </div>
            </article>
            {editor !== 'new' && editor?.id === item.id && (
              <ItemEditor pathId={path.id} item={editor} close={close} />
            )}
          </li>
        ))}
      </ol>
      {deleting && (
        <ConfirmationDialog
          title="Xóa nhiệm vụ?"
          confirmLabel="Xóa nhiệm vụ"
          danger
          busy={mutation.isPending}
          fallbackFocus={add}
          error={mutation.error ? pathError(mutation.error) : undefined}
          onCancel={() => {
            mutation.reset()
            setDeleting(null)
          }}
          onConfirm={() =>
            mutation.mutate(
              { path: '/learning-path-items/' + deleting.id, method: 'DELETE' },
              { onSuccess: () => setDeleting(null) },
            )
          }
        >
          Xóa “{deleting.title}” khỏi lộ trình? Tiến độ sẽ được tính lại.
        </ConfirmationDialog>
      )}
    </>
  )
}
