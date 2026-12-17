import { useState } from 'react'
import { Link } from 'react-router'
import { Alert, Button, Panel, TextArea, TextInput } from '../../components/ui/primitives'
import { secondaryLinkClass } from '../../components/ui/styles'
import { fields, formatDate, labels, plain, type Application, type FormDataFields } from './data'
import type { useReceipt } from './operations'

export function Badge({ status }: { status: Application['status'] }) {
  const colors = {
    DRAFT: 'bg-slate-100 text-slate-700',
    PENDING: 'bg-amber-50 text-amber-900',
    REJECTED: 'bg-red-50 text-red-800',
    APPROVED: 'bg-emerald-50 text-emerald-800',
    WITHDRAWN: 'bg-slate-100 text-slate-700',
  }
  return (
    <span className={'inline-flex rounded-full px-3 py-1 text-xs font-semibold ' + colors[status]}>
      {labels[status]}
    </span>
  )
}
export function Privacy() {
  return (
    <aside className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm leading-6 text-indigo-950">
      <h2 className="font-semibold">Bảo vệ thông tin của bạn</h2>
      <p>
        Chỉ bạn và quản trị viên xét duyệt hồ sơ đã gửi được xem minh chứng. BrainSpace xét duyệt
        nội bộ, không công khai và không chuyển tệp cho AI.
      </p>
      <p>
        Chỉ gửi tài liệu bạn có quyền sử dụng. Che số giấy tờ, địa chỉ, ngày sinh và thông tin nhạy
        cảm. Không gửi căn cước hoặc hộ chiếu.
      </p>
      <p>
        Sau 30 ngày không cập nhật, bản nháp được rút tự động. Quyền đọc tệp kết thúc sau 30 ngày kể
        từ khi duyệt, từ chối hoặc rút. Lịch sử và lý do được giữ lại.
      </p>
    </aside>
  )
}
export function Message({ text }: { text: string }) {
  return text ? (
    <div tabIndex={-1} ref={focusNotice}>
      <Alert tone="error">{text}</Alert>
    </div>
  ) : null
}
function focusNotice(node: HTMLElement | null) {
  node?.focus()
}
export function Recovery({
  receipt,
  check,
  busy,
}: {
  receipt: ReturnType<typeof useReceipt>
  check: () => void
  busy: string
}) {
  return (
    <>
      {receipt.blocked && (
        <Alert tone="error">Trình duyệt chặn lưu mã đối soát. Hãy giữ trang này mở.</Alert>
      )}
      {receipt.pending && busy !== 'upload' && busy !== 'create' && (
        <Panel>
          <h2 className="font-semibold">Chưa xác nhận được kết quả</h2>
          <p className="text-sm text-slate-700">
            {receipt.absent
              ? 'Yêu cầu trước có thể vẫn đang xử lý. Nếu gửi lại, hãy dùng đúng nội dung và tệp ban đầu.'
              : 'Kiểm tra trước khi gửi lại. Trang chỉ lưu mã yêu cầu, không lưu nội dung hoặc tệp trong trình duyệt.'}
          </p>
          <Button variant="secondary" disabled={!!busy} busy={busy === 'lookup'} onClick={check}>
            Kiểm tra kết quả
          </Button>
        </Panel>
      )}
    </>
  )
}
export function Editor({
  values,
  change,
}: {
  values: FormDataFields
  change: (next: FormDataFields) => void
}) {
  const [seen, touch] = useState<Partial<Record<keyof FormDataFields, boolean>>>({})
  return (
    <Panel>
      <div>
        <h2 className="text-lg font-semibold">Thông tin ứng viên</h2>
        <p className="text-sm text-slate-600">
          Các mục có dấu * là bắt buộc. Tên trong hồ sơ không thay đổi tên tài khoản.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(([key, label, max, required, hint]) => {
          const value = values[key],
            bad = !plain(value) || (seen[key] && required && !value.trim())
          const props = {
            id: key,
            placeholder: hint,
            required,
            maxLength: max,
            value,
            onBlur: () => touch({ ...seen, [key]: true }),
            'aria-invalid': !!bad,
            'aria-describedby': key + '-note',
            onChange: (e: { target: { value: string } }) =>
              change({ ...values, [key]: e.target.value }),
          }
          return (
            <div key={key} className={max > 200 ? 'sm:col-span-2' : ''}>
              <label className="text-sm font-medium" htmlFor={key}>
                {label}
                {required ? ' *' : ' (nếu có)'}
              </label>
              {max > 300 ? (
                <TextArea rows={key === 'education' ? 2 : 3} {...props} />
              ) : (
                <TextInput {...props} />
              )}
              <div
                id={key + '-note'}
                className="mt-1 flex justify-between gap-2 text-xs text-slate-500"
              >
                <span className="text-red-700">{bad ? 'Nhập nội dung hợp lệ.' : ''}</span>
                <span>
                  {value.length}/{max}
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
export function Facts({ data }: { data: Application }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {fields.map(
        ([key, label, , required]) =>
          (required || data[key]) && (
            <div className="min-w-0" key={key}>
              <dt className="text-sm text-slate-600">{label}</dt>
              <dd className="mt-1 whitespace-pre-wrap font-medium">{data[key]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}
export function Outcome({ data, instructor }: { data: Application; instructor: boolean }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge status={data.status} />
        <span className="text-sm text-slate-600">
          {formatDate(data.reviewedAt ?? data.withdrawnAt ?? data.submittedAt ?? data.updatedAt)}
        </span>
      </div>
      {data.submittedAt && data.status !== 'PENDING' && (
        <p className="text-sm text-slate-600">Đã gửi lúc {formatDate(data.submittedAt)}</p>
      )}
      {data.status === 'PENDING' && <p>Hồ sơ đã gửi được giữ nguyên trong quá trình xét duyệt.</p>}
      {data.reviewReason && (
        <div>
          <h2 className="font-semibold">Nhận xét của quản trị viên</h2>
          <p className="mt-1 whitespace-pre-wrap">{data.reviewReason}</p>
        </div>
      )}
      {data.reviewerId && (
        <p className="text-xs text-slate-600">Mã người xét duyệt · {data.reviewerId}</p>
      )}
      {data.status === 'APPROVED' && !instructor && !data.applicant && (
        <p>Đây là quyết định trước đây. Vai trò hiện tại của bạn là Học viên.</p>
      )}
      {instructor && (
        <Link className={secondaryLinkClass} to="/instructor/courses">
          Vào không gian giảng dạy
        </Link>
      )}
    </Panel>
  )
}
