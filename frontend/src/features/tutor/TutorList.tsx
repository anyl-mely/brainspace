import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  TextInput,
} from '../../components/ui/primitives'
import { cx, focusRing, secondaryLinkClass } from '../../components/ui/styles'
import { useAccount } from '../auth/account.context'
import { clearTurn, turnScope } from './pending-turn'
import { Pages } from '../course/CourseShared'
import { documents, detail, stamp } from '../library/library-data'
import {
  conversation,
  conversations,
  title,
  tutorError,
  tutorWrite,
  useTutorRead,
  useTutorKey,
  useTutorUpdates,
  writeOptions,
  type Conversation,
} from './tutor-data'

function useSearch() {
  const [page, setPage] = useState(1)
  const [value, set] = useState('')
  const [search, setSearch] = useState('')
  function field(label: string) {
    return (
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(1)
          setSearch(value.trim())
        }}
      >
        <label className="min-w-0 flex-1 text-sm font-medium">
          {label}
          <TextInput
            type="search"
            autoComplete="off"
            maxLength={150}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <Button type="submit" variant="secondary">
          Tìm
        </Button>
      </form>
    )
  }
  return {
    field,
    page,
    setPage,
    search,
    params: new URLSearchParams({ search, page: String(page) }).toString(),
  }
}
function Picker({ choose }: { choose: (doc: { id: string; title: string }) => void }) {
  const filter = useSearch()
  const query = useTutorRead('/documents?status=READY&limit=5&' + filter.params, documents)
  return (
    <div className="space-y-3">
      {filter.field('Tìm tài liệu sẵn sàng')}
      {query.isError ? (
        <>
          <Alert tone="error">{tutorError(query.error)}</Alert>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Thử lại
          </Button>
        </>
      ) : !query.data ? (
        <LoadingState />
      ) : (
        <>
          {!query.data.items.length ? (
            <p className="text-sm text-slate-600">
              {filter.search
                ? 'Không tìm thấy tài liệu phù hợp.'
                : 'Bạn chưa có tài liệu sẵn sàng.'}{' '}
              <Link className="font-semibold text-indigo-700 underline" to="/app/library">
                Mở Thư viện
              </Link>
            </p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {query.data.items.map((doc) => (
                <li key={doc.id}>
                  <button
                    className={cx(
                      'flex min-h-11 w-full items-center gap-3 rounded-lg p-2 text-left text-sm font-medium hover:bg-indigo-50',
                      focusRing,
                    )}
                    onClick={() => choose({ id: doc.id, title: doc.title })}
                  >
                    <span className="rounded bg-slate-100 p-1 text-xs text-slate-600">
                      {doc.mimeType === 'application/pdf' ? 'PDF' : 'TXT'}
                    </span>
                    {doc.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Pages
            data={query.data.pagination}
            busy={query.isFetching}
            setPage={filter.setPage}
            maxPage={100000}
          />
        </>
      )}
    </div>
  )
}
function Selected({
  id,
  clear,
  create,
}: {
  id: string
  clear: () => void
  create: (docId: string) => void
}) {
  const query = useTutorRead('/documents/' + id, detail)
  if (query.isPending) return <LoadingState />
  const ready = query.data?.status === 'READY' && !query.isError && query.isFetchedAfterMount
  return (
    <>
      {ready ? (
        <div className="rounded-lg bg-indigo-50 p-3 text-sm font-medium text-indigo-900">
          {query.data?.title}
        </div>
      ) : (
        <Alert tone="error">Tài liệu chưa sẵn sàng hoặc không còn khả dụng.</Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={clear}>
          Chọn lại
        </Button>
        <Button disabled={!ready} onClick={() => create(id)}>
          Tạo hội thoại
        </Button>
      </div>
    </>
  )
}
function NewConversation({ initial, close }: { initial?: string; close: () => void }) {
  const account = useAccount()
  const navigate = useNavigate()
  const [doc, setDoc] = useState(initial)
  const [name, setName] = useState('')
  const [invalid, setInvalid] = useState(false)
  const save = useMutation({
    ...tutorWrite,
    mutationFn: (documentId: string) =>
      account.request('/conversations', conversation, {
        ...writeOptions,
        json: { documentId, title: name.trim() },
      }),
  })
  function submit(id: string) {
    if (!title.safeParse(name).success) {
      setInvalid(true)
      return
    }
    save.mutate(id, {
      onSuccess: (row) => void navigate('/app/tutor/' + row.id, { replace: !!initial }),
    })
  }
  return (
    <Panel>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Hội thoại mới</h2>
        <Button variant="ghost" disabled={save.isPending} onClick={close}>
          Hủy
        </Button>
      </div>
      <label className="block text-sm font-medium">
        Tiêu đề
        <TextInput
          autoComplete="off"
          required
          maxLength={150}
          aria-invalid={invalid}
          disabled={save.isPending}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setInvalid(false)
          }}
        />
      </label>
      {invalid && <Alert tone="error">Nhập tiêu đề từ 1 đến 150 ký tự.</Alert>}
      <p className="text-sm text-slate-600">
        Mỗi hội thoại dùng một tài liệu cố định. Khi xóa tài liệu, lịch sử vẫn được giữ đến khi bạn
        xóa hội thoại.
      </p>
      {save.isPending ? (
        <LoadingState label="Đang tạo hội thoại…" />
      ) : doc ? (
        <Selected
          id={doc}
          clear={() => {
            save.reset()
            setDoc(undefined)
          }}
          create={submit}
        />
      ) : (
        <Picker
          choose={(d) => {
            setDoc(d.id)
            if (!name) setName(d.title)
          }}
        />
      )}
      {save.isError && <Alert tone="error">{tutorError(save.error)}</Alert>}
    </Panel>
  )
}
function EditDialog({
  item,
  remove,
  close,
}: {
  item: Conversation
  remove: boolean
  close: () => void
}) {
  const account = useAccount()
  const [value, setValue] = useState(item.title)
  const valid = title.safeParse(value).success
  const client = useQueryClient()
  const key = useTutorKey()
  const path = '/conversations/' + item.id
  const action = useMutation({
    ...tutorWrite,
    mutationFn: async () => {
      if (remove) await account.request(path, z.undefined(), { ...writeOptions, method: 'DELETE' })
      else
        await account.request(path, conversation, {
          ...writeOptions,
          method: 'PATCH',
          json: { title: value.trim() },
        })
    },
    onSuccess: async () => {
      if (remove && key[1]) clearTurn(turnScope(key[1], item.id))
      client.removeQueries({ queryKey: key, type: 'inactive' })
      await client.invalidateQueries({ queryKey: key })
      if (remove && typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('brainspace-tutor')
        channel.postMessage('refresh')
        channel.close()
      }
    },
  })
  return (
    <ConfirmationDialog
      title={remove ? 'Xóa hội thoại?' : 'Đổi tên hội thoại'}
      danger={remove}
      confirmLabel={remove ? 'Xóa hội thoại' : 'Lưu tên'}
      onCancel={close}
      busy={action.isPending}
      confirmDisabled={!remove && !valid}
      onConfirm={() => action.mutate(undefined, { onSuccess: close })}
    >
      {remove ? (
        <p>Toàn bộ tin nhắn trong “{item.title}” sẽ bị xóa vĩnh viễn. Tài liệu vẫn ở Thư viện.</p>
      ) : (
        <label className="block">
          Tiêu đề
          <TextInput
            required
            autoComplete="off"
            maxLength={150}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      )}
      {!remove && !valid && <Alert tone="error">Nhập tiêu đề từ 1 đến 150 ký tự.</Alert>}
      {action.isError && <Alert tone="error">{tutorError(action.error)}</Alert>}
    </ConfirmationDialog>
  )
}
export function TutorList() {
  const location = useLocation()
  const initial = z.object({ documentId: z.uuid() }).safeParse(location.state)
  return <List key={useTutorKey().join(':') + location.key} initial={initial.data?.documentId} />
}
function List({ initial }: { initial?: string }) {
  useTutorUpdates()
  const filter = useSearch()
  const query = useTutorRead('/conversations?' + filter.params, conversations)
  const [creating, show] = useState(!!initial)
  const [edit, set] = useState<{ item: Conversation; remove: boolean }>()
  const data = query.data
  return (
    <div className="space-y-5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Gia sư AI"
          description="Hỏi về một tài liệu và đối chiếu câu trả lời với đoạn gốc."
        />
        {!creating && <Button onClick={() => show(true)}>+ Hội thoại mới</Button>}
      </div>
      <div
        className={cx(
          'grid items-start gap-5',
          creating && 'xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
        )}
      >
        {creating && <NewConversation initial={initial} close={() => show(false)} />}
        <Panel>
          <h2 className="text-lg font-semibold">Hội thoại của tôi</h2>
          {filter.field('Tìm theo tiêu đề')}
          {query.isError ? (
            <>
              <Alert tone="error">{tutorError(query.error)}</Alert>
              <Button variant="secondary" onClick={() => void query.refetch()}>
                Thử lại
              </Button>
            </>
          ) : !data ? (
            <LoadingState />
          ) : (
            <>
              {!data.items.length ? (
                <p className="py-5 text-center text-sm text-slate-600">
                  {filter.search
                    ? 'Không tìm thấy hội thoại.'
                    : 'Chưa có hội thoại. Chọn Hội thoại mới để bắt đầu.'}
                </p>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {data.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-3 py-4">
                      <div className="hidden size-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 sm:flex">
                        <LayoutIcon name="ai" />
                      </div>
                      <div className="min-w-0 flex-1 basis-44 space-y-1">
                        <Link
                          className={cx('font-semibold text-indigo-700 hover:underline', focusRing)}
                          to={'/app/tutor/' + item.id}
                        >
                          {item.title}
                        </Link>
                        <p className="text-sm text-slate-700">
                          {item.document?.title ?? 'Nguồn không còn khả dụng'}
                        </p>
                        <time className="text-xs text-slate-500" dateTime={item.updatedAt}>
                          {stamp(item.updatedAt)}
                        </time>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" onClick={() => set({ item, remove: false })}>
                          Đổi tên
                        </Button>
                        <Button
                          variant="ghost"
                          className="text-red-700"
                          onClick={() => set({ item, remove: true })}
                        >
                          Xóa
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <Pages
                data={data.pagination}
                busy={query.isFetching}
                setPage={filter.setPage}
                maxPage={100000}
              />
              {filter.page > 1 && !data.items.length && (
                <Button className={secondaryLinkClass} onClick={() => filter.setPage(1)}>
                  Về trang đầu
                </Button>
              )}
            </>
          )}
        </Panel>
      </div>
      {edit && <EditDialog {...edit} close={() => set(undefined)} />}
    </div>
  )
}
