import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { cx, secondaryLinkClass } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { Back, Chips, FileBadge, Retry, State, TagPicker } from './LibraryShared'
import {
  detail,
  fileSize,
  libraryError,
  indexAccepted,
  needsPolling,
  processingError,
  stamp,
  useChange,
  useDownload,
  useLibraryKey,
  useLibraryLinks,
  useLibraryQuery,
  type DocumentDetail,
} from './library-data'

export function UploadPage() {
  return (
    <div className="max-w-3xl space-y-4 [overflow-wrap:anywhere]">
      <Back />
      <PageHeader
        title="Tải tài liệu lên"
        description="Tệp được lưu trong thư viện cá nhân. Chỉ bạn có quyền truy cập."
      />
      <DocumentForm key={JSON.stringify(useLibraryKey())} />
    </div>
  )
}

function DocumentForm({ doc, close }: { doc?: DocumentDetail; close?: (saved?: boolean) => void }) {
  const { to, list } = useLibraryLinks()
  const [title, setTitle] = useState(doc?.title ?? '')
  const [selected, setSelected] = useState(doc?.tags.map((t) => t.id) ?? [])
  const [file, setFile] = useState<File>()
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const save = useChange()
  const dirty =
    !!file ||
    title !== (doc?.title ?? '') ||
    selected.length !== (doc?.tags.length ?? 0) ||
    selected.some((id) => !doc?.tags.some((t) => t.id === id))
  const { blocker, navigateAfterSave } = useCourseNavigation(dirty, save.isPending)
  function choose(files: FileList | null) {
    if (save.isPending) return
    const next = files?.[0]
    save.reset()
    setFile(undefined)
    if (!next || files?.length !== 1) return setError('Chọn một tệp duy nhất.')
    if (!next.size || next.size > 10485760)
      return setError('Tệp phải có nội dung và không vượt quá 10 MiB.')
    if (!(
      (/\.pdf$/i.test(next.name) && next.type === 'application/pdf') ||
      (/\.txt$/i.test(next.name) && next.type === 'text/plain')
    ))
      return setError('Chọn tệp PDF hoặc TXT UTF-8 đúng định dạng.')
    setFile(next)
    setTitle((current) => current || next.name.replace(/\.[^.]+$/, '').slice(0, 150))
    setError('')
  }
  return (
    <Panel>
      <form
        className="space-y-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (save.isPending) return
          if (!file && !doc) return setError('Chọn tệp để tải lên.')
          if (!title.trim()) return setError('Hãy nhập tiêu đề tài liệu.')
          setError('')
          if (doc) {
            save.mutate(
              {
                path: '/documents/' + doc.id,
                method: 'PATCH',
                schema: detail,
                json: { title: title.trim(), tagIds: selected },
              },
              { onSuccess: () => close?.(true) },
            )
          } else if (file) {
            const body = new FormData()
            body.append('file', file)
            body.append('title', title.trim())
            body.append('tagIds', JSON.stringify(selected))
            save.mutate(
              { path: '/documents', method: 'POST', schema: detail, body },
              { onSuccess: (data) => navigateAfterSave(to(detail.parse(data).id)) },
            )
          }
        }}
      >
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-5 text-sm font-medium">
          {!doc && (
            <label
              className={cx(
                'relative flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-indigo-600',
                drag
                  ? 'border-indigo-600 bg-indigo-50'
                  : 'border-slate-300 bg-slate-50 hover:border-indigo-400',
              )}
              onDragOver={(e) => {
                e.preventDefault()
                setDrag(true)
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDrag(false)
                choose(e.dataTransfer.files)
              }}
            >
              <input
                aria-label="Chọn tệp"
                type="file"
                className="sr-only"
                accept=".pdf,.txt,application/pdf,text/plain"
                onChange={(e) => {
                  choose(e.target.files)
                  e.target.value = ''
                }}
              />
              {file ? (
                <>
                  <FileBadge pdf={file.type === 'application/pdf'} />
                  <b>{file.name}</b>
                  <span>{fileSize(file.size)} · Chọn tệp khác</span>
                </>
              ) : (
                <>
                  <svg
                    width="36"
                    height="36"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    className="text-indigo-600"
                    strokeWidth="1.6"
                    aria-hidden="true"
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 17a5 5 0 0 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1 0 8M12 21V10m-4 4 4-4 4 4" />
                  </svg>
                  <span>
                    <span className="font-semibold text-indigo-700 underline">Chọn tệp</span> hoặc
                    kéo thả vào đây
                  </span>
                </>
              )}
              <span className="text-xs font-normal text-slate-600">
                PDF có văn bản (tối đa 100 trang) hoặc TXT UTF-8 · Tối đa 10 MiB
              </span>
            </label>
          )}
          <label>
            Tiêu đề
            <TextInput
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setError('')
              }}
              placeholder="Nhập tên tài liệu"
              maxLength={150}
              required
            />
          </label>
          <TagPicker selected={selected} setSelected={setSelected} initial={doc?.tags} />
        </fieldset>
        {!doc && (
          <Alert>
            BrainSpace tự trích xuất văn bản sau khi tải lên. Chỉ khi bạn xác nhận lập chỉ mục, tiêu
            đề và văn bản mới được gửi đến Google Gemini. PDF chỉ có ảnh quét chưa được hỗ trợ.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        {save.isError && <Alert tone="error">{libraryError(save.error)}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" busy={save.isPending}>
            {doc ? 'Lưu thay đổi' : save.isPending ? 'Đang tải lên…' : 'Tải lên'}
          </Button>
          <Button
            variant="secondary"
            disabled={save.isPending}
            onClick={() => (close ? close() : navigateAfterSave(list))}
          >
            Hủy
          </Button>
        </div>
      </form>
      <CourseNavigationDialog blocker={blocker} busy={save.isPending} />
    </Panel>
  )
}

export function DocumentView() {
  const { documentId } = useParams()
  const id = z.uuid().safeParse(documentId)
  const key = useLibraryKey()
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <Back />
      {id.success ? (
        <ReadDocument id={id.data} key={JSON.stringify([...key, id.data])} />
      ) : (
        <Alert tone="error">Đường dẫn tài liệu không hợp lệ.</Alert>
      )}
    </div>
  )
}
function ReadDocument({ id }: { id: string }) {
  const [editing, setEditing] = useState(false)
  const query = useLibraryQuery('/documents/' + id, detail, editing ? undefined : needsPolling)
  const [saved, setSaved] = useState(false)
  const doc = query.data
  if (query.isError || query.isPaused)
    return <Retry error={query.error} retry={() => void query.refetch()} />
  if (!doc || !query.isFetchedAfterMount) return <LoadingState label="Đang tải tài liệu…" />
  if (editing)
    return (
      <div className="max-w-3xl space-y-4">
        <PageHeader title="Chỉnh sửa tài liệu" />
        <DocumentForm
          doc={doc}
          close={(success) => {
            setEditing(false)
            setSaved(!!success)
          }}
        />
      </div>
    )
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <FileBadge pdf={doc.mimeType === 'application/pdf'} />
          <PageHeader
            title={doc.title}
            description={doc.originalName + ' · ' + fileSize(doc.sizeBytes)}
          />
        </div>
        <Actions
          doc={doc}
          edit={() => {
            setEditing(true)
            setSaved(false)
          }}
        />
      </div>
      {saved && <Alert tone="success">Đã lưu thay đổi.</Alert>}
      <Panel>
        <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
          <span role="status">
            <State doc={doc} />
          </span>
          <span>Tải lên {stamp(doc.createdAt)}</span>
          <span>Cập nhật {stamp(doc.updatedAt)}</span>
        </div>
        <Chips items={doc.tags} />
        {doc.status === 'UPLOADED' && (
          <Alert>Tệp đã được lưu riêng tư (UPLOADED) và đang chờ trích xuất văn bản.</Alert>
        )}
        {doc.status === 'FAILED' && <ProcessingFailure doc={doc} />}
        {doc.status === 'PROCESSING' && doc.extractedText && doc.chunkCount > 0 && (
          <IndexDocument doc={doc} />
        )}
        {doc.extractedText && (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Văn bản trích xuất</h2>
            <p className="max-h-96 overflow-auto whitespace-pre-wrap" tabIndex={0}>
              {doc.extractedText}
            </p>
          </section>
        )}
      </Panel>
    </>
  )
}

function IndexDocument({ doc }: { doc: DocumentDetail }) {
  const [review, setReview] = useState<{ id: string; updatedAt: string } | null>(null)
  const submitting = useRef(false)
  const index = useChange()
  const current = review && review.id === doc.id && review.updatedAt === doc.updatedAt
  if (doc.indexing)
    return (
      <Alert>Bạn có thể rời trang này. Hãy giữ phiên đăng nhập đến khi lập chỉ mục xong.</Alert>
    )
  if (!doc.indexingAvailable)
    return (
      <Alert>
        AI hiện không khả dụng cho tài liệu này. Bạn vẫn có thể đọc, chỉnh sửa và tải tệp gốc.
      </Alert>
    )
  return (
    <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 text-sm text-slate-700">
      {doc.indexingBusy && (
        <Alert>
          AI đang bận. Bạn vẫn còn nguyên lượt xử lý. Hãy xác nhận lại khi muốn tiếp tục.
        </Alert>
      )}
      <p>
        Để tìm các đoạn liên quan đến câu hỏi, BrainSpace cần gửi tiêu đề và {doc.chunkCount} đoạn
        văn bản đến Google Gemini.
      </p>
      <Button
        busy={index.isPending}
        onClick={() => {
          index.reset()
          setReview({ id: doc.id, updatedAt: doc.updatedAt })
        }}
      >
        Lập chỉ mục AI
      </Button>
      {index.isError && <Alert tone="error">{libraryError(index.error)}</Alert>}
      {review && !current && !index.isPending && !index.isError && !index.isSuccess && (
        <Alert>Tài liệu đã thay đổi. Hãy kiểm tra nội dung rồi xác nhận lại.</Alert>
      )}
      {current && (
        <ConfirmationDialog
          title="Gửi văn bản đến Google Gemini?"
          confirmLabel="Đồng ý gửi"
          scrollableBody
          busy={index.isPending}
          onCancel={() => setReview(null)}
          onConfirm={() => {
            if (submitting.current) return
            submitting.current = true
            index.mutate(
              {
                method: 'POST',
                path: '/documents/' + review.id + '/index',
                json: { confirmProviderTransfer: true, expectedUpdatedAt: review.updatedAt },
                schema: indexAccepted,
              },
              {
                onSettled: () => {
                  submitting.current = false
                  setReview(null)
                },
              },
            )
          }}
        >
          <p>
            BrainSpace sẽ gửi tiêu đề “{doc.title}” và toàn bộ văn bản đã trích xuất để tạo chỉ mục
            tìm kiếm. Tệp gốc vẫn ở thư viện.
          </p>
          <p>
            Ở gói miễn phí, Google có thể dùng nội dung để cải thiện sản phẩm và cho người xem xét.
          </p>
          <p className="font-semibold">
            Chỉ gửi tài liệu mẫu được phép sử dụng. Không gửi dữ liệu cá nhân, tài liệu riêng tư
            hoặc bí mật.
          </p>
        </ConfirmationDialog>
      )}
    </div>
  )
}

function ProcessingFailure({ doc }: { doc: DocumentDetail }) {
  const retry = useChange()
  return (
    <div className="space-y-3">
      <Alert tone="error">
        {processingError(doc.failureCode)} Bạn vẫn có thể tải tệp gốc.
        {doc.canRetry &&
          doc.failureCode === 'EMBEDDING_FAILED' &&
          ' Thử lại sẽ dùng một lượt xử lý. Bạn cần xác nhận lại trước khi gửi đến Google Gemini.'}
        {!doc.canRetry && ' Đã hết lượt xử lý.'}
      </Alert>
      {doc.canRetry && (
        <Button
          variant="secondary"
          busy={retry.isPending}
          onClick={() =>
            retry.mutate({
              method: 'POST',
              path: '/documents/' + doc.id + '/retry',
              schema: detail,
            })
          }
        >
          Thử lại
        </Button>
      )}
      {retry.isError && <Alert tone="error">{libraryError(retry.error)}</Alert>}
    </div>
  )
}

function Actions({ doc, edit }: { doc: DocumentDetail; edit: () => void }) {
  const [open, setOpen] = useState(false)

  const download = useDownload(doc)
  const remove = useChange()
  const navigate = useNavigate()
  const { list } = useLibraryLinks()

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        busy={download.isPending}
        onClick={() =>
          download.mutate(undefined, {
            onSuccess: (blob) => {
              const link = document.createElement('a')
              link.href = URL.createObjectURL(blob)
              link.download =
                'document-' + doc.id + (doc.mimeType === 'application/pdf' ? '.pdf' : '.txt')
              link.click()
              setTimeout(() => URL.revokeObjectURL(link.href), 10000)
            },
          })
        }
      >
        Tải xuống
      </Button>
      <Button variant="secondary" onClick={edit}>
        Chỉnh sửa
      </Button>
      {doc.status === 'READY' && (
        <Link
          className={secondaryLinkClass}
          to="/app/flashcards/new"
          state={{ documentId: doc.id }}
        >
          Tạo thẻ ghi nhớ
        </Link>
      )}
      {doc.status === 'READY' && (
        <Link className={secondaryLinkClass} to="/app/tutor" state={{ documentId: doc.id }}>
          Hỏi Gia sư AI
        </Link>
      )}
      <Button
        variant="ghost"
        className="text-red-700 enabled:hover:bg-red-50"
        onClick={() => {
          remove.reset()
          setOpen(true)
        }}
      >
        Xóa
      </Button>
      {download.isError && <Alert tone="error">{libraryError(download.error)}</Alert>}
      {open && (
        <ConfirmationDialog
          title="Xóa tài liệu?"
          danger
          confirmLabel="Xóa tài liệu"
          busy={remove.isPending}
          error={remove.isError ? libraryError(remove.error) : undefined}
          onCancel={() => setOpen(false)}
          onConfirm={() =>
            remove.mutate(
              { method: 'DELETE', path: '/documents/' + doc.id },
              {
                onSuccess: () => void navigate(list, { replace: true }),
                onError: (error) => {
                  if (error instanceof ApiError && error.code === 'CLEANUP_PENDING') {
                    setOpen(false)
                    void navigate(list, { replace: true, state: { cleanupPending: true } })
                  }
                },
              },
            )
          }
        >
          Tệp “{doc.title}” sẽ bị xóa vĩnh viễn. Ghi chú và tài nguyên học tập liên quan được giữ
          lại nhưng sẽ mất liên kết đến tài liệu này. Lịch sử hội thoại vẫn được giữ. Bạn có thể xóa
          riêng trong Gia sư AI.
        </ConfirmationDialog>
      )}
    </div>
  )
}
