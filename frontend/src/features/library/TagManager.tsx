import { useState } from 'react'
import {
  Button,
  TextInput,
  Panel,
  PageHeader,
  Alert,
  LoadingState,
  EmptyState,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Pages } from '../course/CourseShared'
import { Back, Retry } from './LibraryShared'
import {
  libraryError,
  tag,
  tags,
  useChange,
  useLibraryKey,
  useLibraryLinks,
  useLibraryQuery,
  type Tag,
} from './library-data'
import { useNavigate } from 'react-router'

export function TagManager() {
  return (
    <div className="max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      <Back />
      <PageHeader
        title="Quản lý thẻ"
        description="Thẻ giúp phân loại tài liệu trong thư viện. Chủ đề của lộ trình học được quản lý riêng."
      />
      <Manage key={JSON.stringify(useLibraryKey())} />
    </div>
  )
}
function Manage() {
  const [page, setPage] = useState(1)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<Tag>()
  const [deleting, setDeleting] = useState<Tag>()
  const [notice, setNotice] = useState('')
  const [invalid, setInvalid] = useState(false)
  const save = useChange()
  const remove = useChange()
  const query = useLibraryQuery('/tags?page=' + page, tags)
  const data = query.data
  const { filters } = useLibraryLinks()
  const navigate = useNavigate()
  function change(t?: Tag) {
    setName(t?.name ?? '')
    setEditing(t)
    setNotice('')
    setInvalid(false)
    save.reset()
  }
  function resetFilter(id: string) {
    if (filters.get('tagId') !== id) return
    filters.delete('tagId')
    filters.delete('page')
    void navigate('/app/library/tags?' + filters, { replace: true })
  }
  return (
    <>
      <Panel>
        <form
          className="flex flex-wrap items-end gap-2 text-sm font-medium"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            const value = name.normalize('NFKC').trim().replace(/\s+/gu, ' ')
            if (!value || value.length > 150) {
              setInvalid(true)
              return
            }
            save.mutate(
              {
                method: editing ? 'PATCH' : 'POST',
                path: editing ? '/tags/' + editing.id : '/tags',
                json: { name: value },
                schema: tag,
              },
              {
                onSuccess: () => {
                  if (!editing) setPage(1)
                  change()
                  setNotice(editing ? 'Đã đổi tên thẻ.' : 'Đã tạo thẻ.')
                },
              },
            )
          }}
        >
          <label className="min-w-0 basis-64 grow">
            Tên thẻ
            <TextInput
              id="tag-name"
              value={name}
              required
              maxLength={150}
              disabled={save.isPending}
              onChange={(e) => {
                setName(e.target.value)
                setInvalid(false)
                setNotice('')
              }}
              placeholder="Ví dụ, Cơ sở dữ liệu"
            />
          </label>
          <Button type="submit" busy={save.isPending}>
            {editing ? 'Lưu tên' : 'Tạo thẻ'}
          </Button>
          {editing && (
            <Button variant="secondary" disabled={save.isPending} onClick={() => change()}>
              Hủy
            </Button>
          )}
        </form>
        {invalid && <Alert tone="error">Tên thẻ cần từ 1 đến 150 ký tự.</Alert>}
        {save.isError && <Alert tone="error">{libraryError(save.error)}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
      </Panel>
      {query.isError || query.isPaused ? (
        <Retry error={query.error} retry={() => void query.refetch()} />
      ) : !data || !query.isFetchedAfterMount ? (
        <LoadingState label="Đang tải thẻ…" />
      ) : !data.items.length && page === 1 ? (
        <EmptyState
          title="Chưa có thẻ nào"
          description="Tạo thẻ đầu tiên để nhóm các tài liệu cùng nội dung."
        />
      ) : (
        <Panel>
          <ul className="divide-y divide-slate-200">
            {data.items.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-800">
                  {t.name}
                </span>
                <div className="flex flex-wrap">
                  <Button
                    variant="ghost"
                    disabled={save.isPending}
                    aria-label={'Đổi tên thẻ ' + t.name}
                    onClick={() => {
                      change(t)
                      document.getElementById('tag-name')?.focus()
                    }}
                  >
                    Đổi tên
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={save.isPending}
                    className="text-red-700 enabled:hover:bg-red-50"
                    aria-label={'Xóa thẻ ' + t.name}
                    onClick={() => {
                      remove.reset()
                      setDeleting(t)
                    }}
                  >
                    Xóa
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pages data={data.pagination} setPage={setPage} />
        </Panel>
      )}
      {deleting && (
        <ConfirmationDialog
          title="Xóa thẻ?"
          danger
          confirmLabel="Xóa thẻ"
          busy={remove.isPending}
          error={remove.isError ? libraryError(remove.error) : undefined}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() =>
            remove.mutate(
              { method: 'DELETE', path: '/tags/' + deleting.id },
              {
                onSuccess: () => {
                  if (data?.items.length === 1 && page > 1) setPage(page - 1)
                  if (editing?.id === deleting.id) change()
                  resetFilter(deleting.id)
                  setDeleting(undefined)
                  setNotice('Đã xóa thẻ. Tài liệu được giữ nguyên.')
                },
              },
            )
          }
        >
          Thẻ “{deleting.name}” sẽ được gỡ khỏi tất cả tài liệu. Các tệp vẫn còn trong thư viện của
          bạn.
        </ConfirmationDialog>
      )}
    </>
  )
}
