import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextArea,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { roleLabel, statusLabel } from '../../locales/vi-labels'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { useCourseNavigation } from '../course/course-navigation'
import {
  base,
  home,
  queue,
  detail,
  errorText,
  fileDto,
  plain,
  types,
  type Application,
  type Item,
  type Person,
} from './data'
import { Editor, Facts, Message, Outcome, Privacy, Recovery } from './Common'
import { initial, valid } from './data'
import { useOperation, usePrivate, useReceipt } from './operations'

const prompts = {
  submit: [
    'Gửi hồ sơ xét duyệt?',
    'Xác nhận gửi',
    'Sau khi gửi, bạn không thể sửa thông tin hoặc tệp. Bạn có thể rút khi chưa có quyết định.',
  ],
  withdraw: [
    'Rút hồ sơ?',
    'Xác nhận rút',
    'Hồ sơ này sẽ được đóng và không thể gửi lại. Bạn có thể tạo hồ sơ mới.',
  ],
  remove: ['Gỡ minh chứng?', 'Xác nhận gỡ', 'Tệp sẽ ngừng cho phép tải ngay sau khi gỡ.'],
  APPROVE: [
    'Phê duyệt hồ sơ?',
    'Xác nhận phê duyệt',
    'Tài khoản sẽ được cấp quyền Giảng viên. Tất cả phiên của người nộp sẽ kết thúc và thay đổi quyền được ghi vào nhật ký.',
  ],
  REJECT: [
    'Từ chối hồ sơ?',
    'Xác nhận từ chối',
    'Người nộp sẽ thấy lý do và có thể tạo hồ sơ mới. Quyền tài khoản không thay đổi.',
  ],
} as const
type Intent = keyof typeof prompts
export function Review({ id, user }: { id: string; user: Person }) {
  const admin = user.role === 'ADMIN'
  const path = (admin ? queue : base) + '/' + id
  const query = usePrivate(
    user,
    path,
    detail.refine((d) => d.id === id && (!admin || (!!d.applicant && !!d.submittedAt))),
  )
  return (
    <>
      <Link className={secondaryLinkClass} to={admin ? queue : home}>
        ← {admin ? 'Hàng đợi xét duyệt' : 'Danh sách hồ sơ'}
      </Link>
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <>
          <Message text={errorText(query.error)} />
          <Button onClick={() => void query.refetch()}>Thử lại</Button>
        </>
      ) : (
        <RecordView key={id} user={user} path={path} data={query.data} />
      )}
    </>
  )
}

function RecordView({ user, path, data }: { user: Person; path: string; data: Application }) {
  const admin = user.role === 'ADMIN',
    student = user.role === 'STUDENT'
  const draft = student && data.status === 'DRAFT',
    waiting = data.status === 'PENDING'
  const action = useOperation(user)
  const receipt = useReceipt(user, action, data.id)
  const client = useQueryClient()
  const [edit, change] = useState<ReturnType<typeof initial>>()
  const [reason, comment] = useState('')
  const [consent, agree] = useState(false)
  const [dialog, ask] = useState<Intent>()
  const [remove, selectRemove] = useState('')
  const [mustRead, requireRead] = useState(false)
  const [notice, notify] = useState('')
  const [file, pick] = useState<File>()
  const [kind, setKind] = useState('CERTIFICATE')
  const chooser = useRef<HTMLInputElement>(null)
  const busy = !!action.busy
  const { blocker } = useCourseNavigation(!!edit || !!file || !!reason, busy)
  const processing = data.evidence.some((f) => f.state === 'PROCESSING')
  const ready = data.evidence.length > 0 && !processing
  const fields = edit ?? initial('', data)
  const expectedVersion = data.version
  const locked = busy || mustRead
  const reasonOK = !!reason.trim() && plain(reason) && reason.length <= 1000
  const error =
    file && (!file.size || file.size > 5242880)
      ? 'Chọn tệp có nội dung, tối đa 5 MiB.'
      : file && !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
        ? 'Chỉ hỗ trợ PDF, JPEG và PNG.'
        : ''
  function clearFile() {
    pick(undefined)
    if (chooser.current) chooser.current.value = ''
  }
  function accept(row: Application) {
    if (row.id !== data.id || row.version < expectedVersion || (admin && !row.applicant))
      throw Error('Mismatched detail')
    client.setQueryData(['applications', user.id, user.role, path], row)
    action.invalidate()
    requireRead(false)
    if (row.version !== data.version) {
      agree(false)
      change(undefined)
      comment('')
      clearFile()
    }
  }
  async function fetchCurrent(signal: AbortSignal) {
    const current = await action.account.request(path, detail, { signal, retryUnauthorized: false })
    signal.throwIfAborted()
    accept(current)
    return current
  }
  function reload() {
    notify('')
    void action.run('refresh', async (signal) => {
      await fetchCurrent(signal)
      notify('Đã cập nhật trạng thái hồ sơ.')
    })
  }
  async function afterUpload(_id: string, signal: AbortSignal) {
    requireRead(true)
    clearFile()
    await fetchCurrent(signal)
    notify('Đã cập nhật minh chứng.')
  }
  async function upload(requestKey: string, signal: AbortSignal) {
    const body = new FormData()
    body.append('requestKey', requestKey)
    body.append('evidenceType', kind)
    body.append('expectedVersion', String(expectedVersion))
    body.append('file', file!)
    return action.account.request(
      path + '/evidence',
      fileDto.refine((f) => f.state === 'READY'),
      { method: 'POST', body, signal, retryUnauthorized: false },
    )
  }
  function save(intent: Intent | 'edit') {
    ask(undefined)
    notify('')
    void action.run(intent, async (signal) => {
      const options = { signal, retryUnauthorized: false }
      try {
        if (intent === 'remove') {
          await action.account.request(
            path + '/evidence/' + remove + '?expectedVersion=' + expectedVersion,
            z.undefined(),
            { ...options, method: 'DELETE' },
          )
          signal.throwIfAborted()
          await fetchCurrent(signal)
        } else {
          const decision = intent === 'APPROVE' || intent === 'REJECT'
          const url = path + (decision ? '/decision' : intent === 'edit' ? '' : '/' + intent)
          const payload = decision
            ? { decision: intent, reason }
            : intent === 'edit'
              ? fields
              : intent === 'submit'
                ? { confirmSubmission: true }
                : { confirmWithdrawal: true }
          const row = await action.account.request(url, detail, {
            ...options,
            method: intent === 'edit' ? 'PATCH' : 'POST',
            json: { ...payload, expectedVersion },
          })
          signal.throwIfAborted()
          accept(row)
        }
        notify(
          intent === 'edit'
            ? 'Đã lưu bản nháp.'
            : intent === 'remove'
              ? 'Đã gỡ minh chứng.'
              : 'Đã ghi nhận thay đổi.',
        )
      } catch (e) {
        requireRead(true)
        if (signal.aborted || (e instanceof ApiError && e.status === 401)) throw e
        // Do not repeat a decision or a state transition after losing its response.
        try {
          const latest = await fetchCurrent(signal)
          if (latest.version > expectedVersion) {
            notify('Đã đối chiếu với máy chủ. Bạn đang xem phiên bản mới nhất của hồ sơ.')
            return
          }
        } catch (readError) {
          if (readError instanceof ApiError && readError.status === 401) throw readError
        }
        throw e
      }
    })
  }
  function download(item: Item) {
    notify('')
    void action.run(item.id, async (signal) => {
      const blob = await action.account.request(
        path + '/evidence/' + item.id + '/content',
        z.instanceof(Blob),
        { binary: true, signal, retryUnauthorized: false },
      )
      signal.throwIfAborted()
      if (blob.type !== item.mimeType || blob.size !== item.sizeBytes) throw Error('Invalid file')
      const href = URL.createObjectURL(blob)
      try {
        const link = document.createElement('a')
        link.href = href
        link.download =
          'evidence-' +
          item.id +
          '.' +
          (item.mimeType === 'application/pdf'
            ? 'pdf'
            : item.mimeType === 'image/png'
              ? 'png'
              : 'jpg')
        link.click()
      } finally {
        URL.revokeObjectURL(href)
      }
    })
  }
  const name = admin ? 'Xét duyệt hồ sơ' : draft ? 'Hoàn thiện hồ sơ' : 'Chi tiết hồ sơ'
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title={name}
          description={
            admin
              ? 'Kiểm tra tài liệu và đối chiếu với thông tin ứng viên.'
              : 'Xét duyệt nội bộ của BrainSpace'
          }
        />
        <Button
          variant="secondary"
          disabled={busy || (!!edit && !mustRead)}
          busy={action.busy === 'refresh'}
          onClick={reload}
        >
          Cập nhật trạng thái
        </Button>
      </div>
      <Message text={action.message} />
      {notice && !action.message && <Alert tone="success">{notice}</Alert>}
      {mustRead && <Alert tone="error">Cần cập nhật trạng thái trước khi thao tác tiếp.</Alert>}
      <Outcome data={data} instructor={user.role === 'INSTRUCTOR'} />
      {draft && <Privacy />}
      {admin && data.applicant && (
        <Panel>
          <h2 className="font-semibold">Tài khoản hiện tại</h2>
          <p>
            {roleLabel(data.applicant.role)} · {statusLabel(data.applicant.status)}
          </p>
          {data.applicant.status === 'LOCKED' && (
            <Alert tone="info">Không thể phê duyệt tài khoản bị khóa.</Alert>
          )}
        </Panel>
      )}
      {draft ? (
        <fieldset className="min-w-0 space-y-3" disabled={locked || !!receipt.pending}>
          <Editor
            values={fields}
            change={(v) => {
              change(v)
              notify('')
              action.clear()
            }}
          />
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              busy={action.busy === 'edit'}
              disabled={!edit || !valid(fields)}
              onClick={() => save('edit')}
            >
              Lưu thay đổi
            </Button>
            {edit && (
              <Button variant="ghost" onClick={() => change(undefined)}>
                Hoàn tác
              </Button>
            )}
          </div>
        </fieldset>
      ) : (
        <Panel>
          <h2 className="text-lg font-semibold">Thông tin ứng viên</h2>
          <Facts data={data} />
        </Panel>
      )}
      <Panel>
        <h2 className="text-lg font-semibold">Minh chứng ({data.evidence.length}/3)</h2>
        {data.evidenceExpired ? (
          <p>Minh chứng đã hết hạn lưu giữ.</p>
        ) : (
          !data.evidence.length && <p className="text-sm text-slate-600">Chưa có minh chứng.</p>
        )}
        {data.evidence.map((item) => (
          <div
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3"
          >
            <div>
              <h3 className="font-medium">{types[item.evidenceType]}</h3>
              <p className="text-sm text-slate-600">
                {item.mimeType.split('/')[1]?.toUpperCase()} · {Math.ceil(item.sizeBytes / 1024)}{' '}
                KiB
              </p>
            </div>
            {item.state === 'PROCESSING' ? (
              <p role="status">Đang xử lý tệp…</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  busy={action.busy === item.id}
                  onClick={() => download(item)}
                >
                  Tải xuống
                </Button>
                {draft && (
                  <Button
                    variant="destructive"
                    disabled={locked || !!edit || !!receipt.pending}
                    onClick={() => {
                      selectRemove(item.id)
                      ask('remove')
                    }}
                  >
                    Gỡ tệp
                  </Button>
                )}
              </div>
            )}
          </div>
        ))}
        {student && (
          <Recovery
            receipt={receipt}
            busy={action.busy}
            check={() => receipt.lookup(afterUpload)}
          />
        )}
        {draft && data.evidence.length < 3 && (
          <>
            <p className="text-sm text-slate-600">
              Tải lên 1–3 tệp PDF, JPEG hoặc PNG. Tối đa 5 MiB mỗi tệp, 10 MiB mỗi hồ sơ và 20 MiB
              đang lưu cho mỗi tài khoản. PDF tối đa 100 trang, ảnh tối đa 12 triệu điểm ảnh.
            </p>
            {edit && (
              <p className="text-sm text-amber-900">
                Lưu thay đổi trước khi thêm tệp hoặc gửi hồ sơ.
              </p>
            )}
            <fieldset
              disabled={locked || !!edit || processing || !!(receipt.pending && !receipt.absent)}
              className="grid min-w-0 gap-3 text-sm font-medium sm:grid-cols-[1fr_2fr]"
            >
              <label>
                Loại minh chứng
                <SelectInput value={kind} onChange={(e) => setKind(e.target.value)}>
                  {Object.entries(types).map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </SelectInput>
              </label>
              <label className="min-w-0">
                Chọn tệp
                <input
                  ref={chooser}
                  className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 p-2 file:mr-3 file:font-semibold file:text-indigo-700"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => {
                    pick(e.target.files?.[0])
                    action.clear()
                    notify('')
                  }}
                />
              </label>
            </fieldset>
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={
                  locked ||
                  !!edit ||
                  processing ||
                  !file ||
                  !!error ||
                  !!(receipt.pending && !receipt.absent)
                }
                busy={action.busy === 'upload'}
                onClick={() => receipt.send(upload, afterUpload)}
              >
                {action.busy === 'upload'
                  ? 'Đang tải lên…'
                  : receipt.pending
                    ? 'Gửi lại tệp'
                    : 'Tải minh chứng lên'}
              </Button>
              {action.busy === 'upload' ? (
                <Button variant="ghost" onClick={action.cancel}>
                  Dừng tải
                </Button>
              ) : (
                file && (
                  <Button variant="ghost" disabled={busy} onClick={clearFile}>
                    Bỏ chọn
                  </Button>
                )
              )}
            </div>
          </>
        )}
      </Panel>
      {student && (draft || waiting) && (
        <Panel>
          {draft && (
            <>
              <h2 className="font-semibold">Kiểm tra trước khi gửi</h2>
              <p className="text-sm text-slate-700">
                Cần ít nhất một minh chứng đã tải lên. Sau khi gửi, bạn không thể chỉnh sửa.
              </p>
              <label className="flex items-start gap-3 text-sm">
                <input
                  className="mt-0.5 size-5 shrink-0 accent-indigo-600"
                  type="checkbox"
                  disabled={locked}
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                Tôi xác nhận thông tin chính xác, có quyền cung cấp minh chứng và đồng ý để
                BrainSpace xử lý hồ sơ theo mục đích và thời hạn nêu trên.
              </label>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            {draft && (
              <Button
                disabled={!ready || !!edit || !consent || locked || !!file || !!receipt.pending}
                busy={action.busy === 'submit'}
                onClick={() => ask('submit')}
              >
                Gửi hồ sơ
              </Button>
            )}
            <Button
              variant="destructive"
              disabled={locked || !!edit || !!receipt.pending}
              onClick={() => ask('withdraw')}
            >
              Rút hồ sơ
            </Button>
          </div>
        </Panel>
      )}
      {admin && waiting && data.applicant?.role === 'STUDENT' && (
        <Panel>
          <h2 className="text-lg font-semibold">Quyết định xét duyệt</h2>
          <label className="block text-sm font-medium">
            Nhận xét bắt buộc
            <TextArea
              value={reason}
              disabled={locked}
              rows={4}
              maxLength={1000}
              placeholder="Nêu lý do cụ thể để người nộp hiểu quyết định"
              onChange={(e) => comment(e.target.value)}
            />
          </label>
          <p className="text-sm text-slate-600">
            {reason.length}/1000 · Người nộp sẽ đọc nhận xét. Không chép thông tin nhạy cảm từ tài
            liệu.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              disabled={locked || !ready || !reasonOK || data.applicant.status !== 'ACTIVE'}
              onClick={() => ask('APPROVE')}
            >
              Phê duyệt
            </Button>
            <Button
              variant="destructive"
              disabled={locked || !reasonOK}
              onClick={() => ask('REJECT')}
            >
              Từ chối
            </Button>
          </div>
        </Panel>
      )}
      {student && !draft && !waiting && (
        <Link to={home} className={primaryLinkClass}>
          Tạo hồ sơ mới
        </Link>
      )}
      {dialog && (
        <ConfirmationDialog
          scrollableBody
          title={prompts[dialog][0]}
          confirmLabel={prompts[dialog][1]}
          danger={['REJECT', 'withdraw', 'remove'].includes(dialog)}
          onCancel={() => ask(undefined)}
          onConfirm={() => save(dialog)}
        >
          <p>{prompts[dialog][2]}</p>
          {dialog === 'submit' && (
            <>
              <Facts data={data} />
              <p>
                {data.evidence.length} minh chứng · Chỉ dùng để xét duyệt nội bộ. Quyền tải tệp kết
                thúc sau 30 ngày kể từ khi có quyết định hoặc khi rút hồ sơ.
              </p>
            </>
          )}
          {admin && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{reason}</p>}
        </ConfirmationDialog>
      )}
      <CourseNavigationDialog blocker={blocker} busy={busy} />
    </>
  )
}
