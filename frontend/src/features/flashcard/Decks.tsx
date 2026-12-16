import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { z } from 'zod'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import {
  Alert,
  Button,
  EmptyState,
  LoadingState,
  PageHeader,
  Panel,
} from '../../components/ui/primitives'
import { cx, focusRing, primaryLinkClass } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { Pages } from '../course/CourseShared'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { Back, CardFields, Receipt, Retry, Source, TitleField } from './Shared'
import { FlashcardFace } from './FlashcardFace'
import { DueEntry } from './DueEntry'
import { useFilter } from './useFilter'
import {
  card,
  cardInput,
  deck,
  detail,
  empty,
  endpoint,
  listing,
  message,
  mutation,
  payload,
  root,
  title,
  useCreate,
  useRead,
  useRefresh,
  useScope,
  useUpdates,
  type Editable,
  type Card,
} from './flashcard-data'

export function DeckList() {
  return <List key={useScope().join(':')} />
}
function List() {
  const filter = useFilter()
  const query = useRead(endpoint + '?' + filter.params, listing)
  const data = query.data
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Thẻ ghi nhớ"
          description="Sắp xếp câu hỏi và đáp án theo từng bộ thẻ riêng tư."
        />
        <Link to={root + '/new'} className={primaryLinkClass}>
          + Tạo bộ thẻ
        </Link>
      </div>
      <DueEntry />
      <Panel>
        {filter.field('Tìm theo tên bộ thẻ')}
        {query.isError ? (
          <Retry error={query.error} reload={query.refetch} />
        ) : !data ? (
          <LoadingState />
        ) : (
          <>
            {!data.items.length ? (
              <EmptyState
                title={filter.search ? 'Không tìm thấy bộ thẻ phù hợp' : 'Chưa có bộ thẻ'}
                description={filter.search ? 'Thử một tên khác.' : 'Chọn Tạo bộ thẻ để bắt đầu.'}
              />
            ) : (
              <>
                <p className="text-sm text-slate-600">{data.pagination.total} bộ thẻ</p>
                <ul className="grid gap-4 lg:grid-cols-2">
                  {data.items.map((d) => (
                    <li
                      key={d.id}
                      className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-slate-200 p-4 hover:border-indigo-300"
                    >
                      <div className="flex w-full items-center justify-between gap-2 text-indigo-700">
                        <div className="rounded-lg bg-indigo-50 p-2">
                          <LayoutIcon name="cards" />
                        </div>
                        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                          {d.cardCount} thẻ
                        </span>
                      </div>
                      <Link
                        className={cx(
                          'text-lg font-semibold text-indigo-700 hover:underline',
                          focusRing,
                        )}
                        to={root + '/' + d.id}
                      >
                        {d.title}
                      </Link>
                      <Source doc={d.document} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Pages
              data={data.pagination}
              setPage={filter.setPage}
              busy={query.isFetching}
              maxPage={100000}
            />
          </>
        )}
      </Panel>
    </div>
  )
}
export function DeckDetail() {
  const id = z.uuid().toLowerCase().safeParse(useParams().deckId).data
  const key = useScope().join(':')
  return id ? (
    <Reader key={key + id} id={id} />
  ) : (
    <>
      <Back />
      <Alert tone="error">Đường dẫn bộ thẻ không hợp lệ.</Alert>
    </>
  )
}
function DeckSource({ doc }: { doc: { id: string; title: string } | null }) {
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
type Editing = { original?: Card; value: Editable }
type Dialog =
  | { kind: 'rename'; name: string; updatedAt: string }
  | { kind: 'delete-deck' }
  | { kind: 'delete-card'; id: string }
  | { kind: 'discard' }
function Reader({ id }: { id: string }) {
  useUpdates()
  const path = endpoint + '/' + id
  const [page, setPage] = useState(1)
  const query = useRead(path + '?page=' + page, detail, true, true)
  const data = query.data
  const account = useAccount()
  const refresh = useRefresh()
  const [edit, open] = useState<Editing>()
  const [dialog, show] = useState<Dialog>()
  const [invalid, validate] = useState(false)
  function close() {
    open(undefined)
    validate(false)
    show(undefined)
  }
  const add = useCreate(() => {
    close()
    setPage(Math.max(1, Math.ceil(((data?.cardCount ?? 0) + 1) / 20)))
  }, id)
  const change = useMutation({
    ...mutation,
    mutationFn: async (command: Dialog | Editing) => {
      const options = { retryUnauthorized: false }
      if ('value' in command && command.original) {
        await account.request('/flashcards/' + command.original.id, card, {
          ...options,
          method: 'PATCH',
          json: { ...payload(command.value), expectedUpdatedAt: command.original.updatedAt },
        })
      } else if ('kind' in command) {
        if (command.kind === 'rename')
          await account.request(path, deck, {
            ...options,
            method: 'PATCH',
            json: { title: command.name.trim(), expectedUpdatedAt: command.updatedAt },
          })
        else if (command.kind !== 'discard')
          await account.request(
            command.kind === 'delete-card' ? '/flashcards/' + command.id : path,
            z.undefined(),
            { ...options, method: 'DELETE' },
          )
      }
    },
    onSettled: async (_data, error, cmd) => {
      if ('kind' in cmd && cmd.kind === 'delete-deck' && !error) return
      await refresh()
    },
  })
  const busy = change.isPending || add.busy
  const { blocker, navigateAfterSave } = useCourseNavigation(
    !!edit || dialog?.kind === 'rename' || add.uncertain,
    busy,
  )
  function run(cmd: Dialog | Editing) {
    if (busy) return
    if ('kind' in cmd && cmd.kind === 'discard') {
      close()
      return
    }
    change.mutate(cmd, {
      onSuccess: () => {
        if ('kind' in cmd) {
          if (cmd.kind === 'delete-deck') {
            navigateAfterSave(root)
            void refresh()
            return
          }
          if (cmd.kind === 'delete-card' && data?.cards.length === 1 && page > 1) setPage(page - 1)
        }
        close()
      },
    })
  }
  function begin(cmd: Dialog) {
    change.reset()
    show(cmd)
  }
  function start(original?: Card) {
    change.reset()
    open({
      original,
      value: original
        ? {
            front: original.front,
            back: original.back,
            topicId: original.topic.id,
            topicLabel: original.topic.label,
          }
        : empty,
    })
  }
  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <Back />
      {query.isError ? (
        <Retry error={query.error} reload={query.refetch} />
      ) : !data ? (
        <LoadingState />
      ) : (
        <>
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 flex-1 basis-64 items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm sm:size-12">
                  <LayoutIcon name="cards" className="size-6 sm:size-7" />
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <h1 className="text-xl font-bold tracking-tight sm:text-2xl xl:text-3xl">
                    {data.title}
                  </h1>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">
                    {data.cardCount} thẻ
                  </span>
                </div>
              </div>
              <div className="grid w-full grid-cols-2 gap-2 min-[390px]:flex sm:w-auto sm:items-center">
                <Button
                  className="col-span-2 max-sm:flex-auto max-sm:px-2"
                  disabled={busy || !!edit || add.uncertain}
                  onClick={() => start()}
                >
                  <LayoutIcon name="plus" /> Thêm thẻ
                </Button>
                <Button
                  variant="secondary"
                  className="max-sm:px-2"
                  disabled={busy || !!edit}
                  onClick={() =>
                    begin({ kind: 'rename', name: data.title, updatedAt: data.updatedAt })
                  }
                >
                  <LayoutIcon name="edit" className="size-4" /> Đổi tên
                </Button>
                <div className="sm:ml-2 sm:border-l sm:border-slate-200 sm:pl-4">
                  <Button
                    variant="destructive"
                    className="max-sm:px-2"
                    fullWidth
                    disabled={busy || !!edit}
                    onClick={() => begin({ kind: 'delete-deck' })}
                  >
                    <LayoutIcon name="trash" className="size-4" /> Xóa bộ thẻ
                  </Button>
                </div>
              </div>
            </div>
            <DeckSource doc={data.document} />
          </Panel>
          <Receipt action={add} />
          {edit && (
            <Panel>
              <h2 className="text-lg font-semibold">{edit.original ? 'Sửa thẻ' : 'Thêm thẻ'}</h2>
              <fieldset disabled={busy || add.uncertain} className="min-w-0 space-y-4">
                <CardFields
                  value={edit.value}
                  invalid={invalid}
                  change={(value) => open({ ...edit, value })}
                />
                {change.isError && <Alert tone="error">{message(change.error)}</Alert>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    busy={busy}
                    onClick={() => {
                      validate(true)
                      if (cardInput.safeParse(edit.value).success) {
                        if (edit.original) run(edit)
                        else add.submit(payload(edit.value))
                      }
                    }}
                  >
                    Lưu thẻ
                  </Button>
                  <Button variant="secondary" onClick={() => begin({ kind: 'discard' })}>
                    Hủy
                  </Button>
                </div>
              </fieldset>
            </Panel>
          )}
          {!data.cards.length ? (
            <EmptyState
              title="Chưa có thẻ trên trang này"
              description="Thêm thẻ với câu hỏi, đáp án và chủ đề để bắt đầu."
            />
          ) : (
            <section aria-label="Các thẻ trong bộ" className="space-y-4">
              <p className="flex items-start gap-2 text-sm text-slate-600">
                <LayoutIcon name="bulb" className="size-5 text-indigo-600" />
                Tự trả lời rồi lật thẻ để xem đáp án.
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                {data.cards.map((c, i) => {
                  const number = (data.pagination.page - 1) * data.pagination.limit + i + 1
                  return (
                    <article
                      key={c.id}
                      aria-label={'Thẻ ' + number}
                      className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white shadow-sm"
                    >
                      <FlashcardFace number={number} front={c.front} back={c.back} />
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 sm:px-4">
                        <span className="flex min-w-0 flex-1 basis-14 items-center gap-1.5 text-sm font-medium text-slate-600">
                          <LayoutIcon name="tag" className="size-4 text-slate-500" />
                          <span className="min-w-0">{c.topic.label}</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2 max-[360px]:grid max-[360px]:w-full max-[360px]:grid-cols-2">
                          <Button
                            variant="secondary"
                            aria-description={'Thẻ ' + number}
                            className="px-3"
                            disabled={busy || !!edit}
                            onClick={() => {
                              start(c)
                              window.scrollTo(0, 0)
                            }}
                          >
                            <LayoutIcon name="edit" className="size-4" /> Sửa thẻ
                          </Button>
                          <Button
                            variant="destructive"
                            aria-description={'Thẻ ' + number}
                            className="px-3"
                            disabled={busy || !!edit}
                            onClick={() => begin({ kind: 'delete-card', id: c.id })}
                          >
                            <LayoutIcon name="trash" className="size-4" /> Xóa thẻ
                          </Button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
          )}
          <Pages
            data={data.pagination}
            busy={busy || !!edit || query.isFetching}
            setPage={setPage}
            maxPage={100000}
          />
          {dialog && (
            <ConfirmationDialog
              title={
                dialog.kind === 'rename'
                  ? 'Đổi tên bộ thẻ'
                  : dialog.kind === 'delete-card'
                    ? 'Xóa thẻ?'
                    : dialog.kind === 'discard'
                      ? 'Bỏ thay đổi?'
                      : 'Xóa bộ thẻ?'
              }
              danger={dialog.kind !== 'rename'}
              confirmLabel={
                dialog.kind === 'rename'
                  ? 'Lưu tên'
                  : dialog.kind === 'discard'
                    ? 'Bỏ thay đổi'
                    : 'Xác nhận xóa'
              }
              confirmDisabled={dialog.kind === 'rename' && !title.safeParse(dialog.name).success}
              busy={busy}
              error={change.isError ? message(change.error) : undefined}
              onCancel={() => show(undefined)}
              onConfirm={() => run(dialog)}
            >
              {dialog.kind === 'rename' ? (
                <TitleField value={dialog.name} invalid set={(name) => show({ ...dialog, name })} />
              ) : (
                <p>
                  {dialog.kind === 'discard'
                    ? 'Thay đổi trên thẻ chưa được lưu.'
                    : dialog.kind === 'delete-deck'
                      ? 'Bộ thẻ và tất cả thẻ bên trong sẽ bị xóa vĩnh viễn. Tài liệu và chủ đề vẫn được giữ.'
                      : 'Thẻ này sẽ bị xóa vĩnh viễn.'}
                </p>
              )}
            </ConfirmationDialog>
          )}
        </>
      )}
      <CourseNavigationDialog blocker={blocker} busy={busy} />
    </div>
  )
}
