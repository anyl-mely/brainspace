import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { z } from 'zod'
import {
  Alert,
  Button,
  LoadingState,
  PageHeader,
  Panel,
  SelectInput,
  TextInput,
} from '../../components/ui/primitives'
import { primaryLinkClass, secondaryLinkClass } from '../../components/ui/styles'
import { roleLabel, statusLabel } from '../../locales/vi-labels'
import { useAuth } from '../auth/auth.context'
import { accountUserSchema } from '../auth/account.api'
import { useCourseNavigation } from '../course/course-navigation'
import { CourseNavigationDialog } from '../course/CourseNavigationDialog'
import { base, detail, errorText, formatDate, home, labels, list, queue, type Person } from './data'
import { Badge, Editor, Message, Privacy, Recovery } from './Common'
import { initial, valid } from './data'
import { useOperation, usePrivate, useReceipt } from './operations'
import { Review } from './Review'

export function Applications() {
  const { applicationId } = useParams()
  const { user } = useAuth()
  if (!user) return null
  const key = [user.id, user.role, applicationId].join('/')
  if (applicationId && !z.uuid().safeParse(applicationId).success)
    return <Alert tone="error">Mã hồ sơ không hợp lệ.</Alert>
  return (
    <div className="max-w-5xl space-y-5 [overflow-wrap:anywhere]">
      {applicationId ? (
        <Review key={key} user={user} id={applicationId.toLowerCase()} />
      ) : (
        <Overview key={key} user={user} />
      )}
    </div>
  )
}

function Overview({ user }: { user: Person }) {
  const admin = user.role === 'ADMIN',
    student = user.role === 'STUDENT'
  const [filters, setFilters] = useState({ status: admin ? 'PENDING' : 'ALL', search: '', page: 1 })
  const [draft, edit] = useState('')
  const [state, choose] = useState('PENDING')
  const params = new URLSearchParams({ page: String(filters.page) })
  params.set('status', filters.status)
  if (admin) {
    if (filters.search) params.set('search', filters.search)
  }
  const query = usePrivate(user, (admin ? queue : base) + '?' + params, list)
  const { data } = query
  const [creating, create] = useState(false)
  const open = data?.items.find((i) => ['DRAFT', 'PENDING'].includes(i.status))
  const start = student && filters.status === 'ALL' && filters.page === 1 && !open
  return (
    <>
      <PageHeader
        title={
          admin ? 'Duyệt hồ sơ giảng viên' : student ? 'Đăng ký giảng viên' : 'Hồ sơ giảng viên'
        }
        description={
          admin
            ? 'Đối chiếu chuyên môn và minh chứng trước khi thay đổi quyền giảng dạy.'
            : 'Xem hồ sơ và theo dõi kết quả xét duyệt của BrainSpace.'
        }
      />
      {admin ? (
        <Panel>
          <form
            className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault()
              setFilters({ search: draft.trim(), status: state, page: 1 })
            }}
          >
            <label className="text-sm font-medium">
              Tên hoặc chuyên môn
              <TextInput
                value={draft}
                onChange={(e) => edit(e.target.value)}
                placeholder="Tìm hồ sơ"
                maxLength={100}
              />
            </label>
            <label className="text-sm font-medium">
              Trạng thái
              <SelectInput value={state} onChange={(e) => choose(e.target.value)}>
                {Object.entries(labels)
                  .filter(([id]) => id !== 'DRAFT')
                  .map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                <option value="ALL">Tất cả đã gửi</option>
              </SelectInput>
            </label>
            <Button type="submit">Áp dụng</Button>
          </form>
        </Panel>
      ) : student ? (
        <Panel className="border-indigo-100 bg-gradient-to-br from-indigo-50 to-white">
          <h2 className="text-lg font-semibold">Chia sẻ chuyên môn của bạn</h2>
          <ol className="grid gap-3 text-sm font-medium sm:grid-cols-3">
            {['Điền và lưu bản nháp', 'Thêm minh chứng', 'Kiểm tra và gửi'].map((title, i) => (
              <li className="flex items-center gap-2" key={title}>
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-100 text-indigo-800">
                  {i + 1}
                </span>
                {title}
              </li>
            ))}
          </ol>
          <p className="text-sm leading-6 text-slate-700">
            Bạn vẫn là Học viên cho đến khi được duyệt. Mỗi lần chỉ có một hồ sơ nháp hoặc chờ xét
            duyệt. Tối đa 3 hồ sơ mới trong 24 giờ.
          </p>
          {open && (
            <Link className={primaryLinkClass} to={home + '/' + open.id}>
              {open.status === 'DRAFT' ? 'Tiếp tục bản nháp' : 'Xem hồ sơ đang chờ'}
            </Link>
          )}
          {data && start && !creating && (
            <Button onClick={() => create(true)}>
              {data.items.length ? 'Tạo hồ sơ mới' : 'Tạo bản nháp'}
            </Button>
          )}
        </Panel>
      ) : (
        <Panel>
          <p>Bạn đang có quyền Giảng viên. Không cần gửi thêm hồ sơ.</p>
          <Link className={secondaryLinkClass} to="/instructor/courses">
            Vào không gian giảng dạy
          </Link>
        </Panel>
      )}
      {student && (
        <Create user={user} show={!!data && start && creating} close={() => create(false)} />
      )}
      {student && !creating && <Privacy />}
      {!admin && (
        <label className="block max-w-xs text-sm font-medium">
          Lọc lịch sử
          <SelectInput
            disabled={creating}
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value, page: 1 })}
          >
            <option value="ALL">Tất cả trạng thái</option>
            {Object.entries(labels).map(([id, label]) => (
              <option value={id} key={id}>
                Hồ sơ · {label}
              </option>
            ))}
          </SelectInput>
        </label>
      )}
      {student && filters.status !== 'ALL' && (
        <p className="text-sm text-slate-600">Chọn tất cả trạng thái để tạo hoặc tiếp tục hồ sơ.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {admin ? 'Hồ sơ đã gửi' : 'Lịch sử hồ sơ'}
          {data && ' (' + data.pagination.total + ')'}
        </h2>
        <Button
          variant="secondary"
          disabled={query.isFetching || creating}
          onClick={() => void query.refetch()}
        >
          Làm mới
        </Button>
      </div>
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <Message text={errorText(query.error)} />
      ) : (
        data && (
          <>
            {!data.items.length && (
              <Panel>
                <p className="text-sm text-slate-600">
                  {admin || filters.status !== 'ALL'
                    ? 'Không tìm thấy hồ sơ phù hợp.'
                    : 'Bạn chưa có hồ sơ nào.'}
                </p>
              </Panel>
            )}
            {data.items.map((row) => (
              <Panel
                key={row.id}
                className="flex flex-wrap items-center justify-between gap-4 space-y-0"
              >
                <div className="min-w-0 flex-1 basis-56 space-y-1">
                  <Badge status={row.status} />
                  <h3 className="font-semibold">{row.applicantName}</h3>
                  <p className="text-sm text-slate-700">{row.expertise}</p>
                  <p className="text-xs text-slate-600">
                    {row.applicant &&
                      roleLabel(row.applicant.role) +
                        ' · ' +
                        statusLabel(row.applicant.status) +
                        ' · '}
                    {row.submittedAt ? 'Gửi ' : 'Tạo '}
                    {formatDate(row.submittedAt ?? row.createdAt)}
                  </p>
                </div>
                <Link className={secondaryLinkClass} to={(admin ? queue : home) + '/' + row.id}>
                  Xem hồ sơ<span className="sr-only"> của {row.applicantName}</span>
                </Link>
              </Panel>
            ))}
            {(data.pagination.total > data.pagination.limit || filters.page > 1) && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  disabled={filters.page === 1 || creating}
                  onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                >
                  Trước
                </Button>
                Trang {filters.page}
                <Button
                  variant="secondary"
                  disabled={
                    creating || filters.page * data.pagination.limit >= data.pagination.total
                  }
                  onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                >
                  Sau
                </Button>
              </div>
            )}
          </>
        )
      )}
    </>
  )
}

function Create({ user, show, close }: { user: Person; show: boolean; close: () => void }) {
  const action = useOperation(user)
  const receipt = useReceipt(user, action)
  const [current, setCurrent] = useState<ReturnType<typeof initial>>()
  const profile = usePrivate(
    user,
    '/users/me',
    accountUserSchema.pick({ displayName: true, email: true }),
  )
  const values = current ?? initial(profile.data?.displayName ?? '')
  const { blocker, navigateAfterSave } = useCourseNavigation(!!current, !!action.busy)
  const done = (id: string) => navigateAfterSave(home + '/' + id)
  const pending = !!action.busy
  return (
    <>
      <Message text={action.message} />
      <Recovery receipt={receipt} check={() => receipt.lookup(done)} busy={action.busy} />
      {show && (
        <>
          <Privacy />
          {profile.data && (
            <p className="text-sm text-slate-600">
              Tài khoản Học viên · {profile.data.displayName} · {profile.data.email.slice(0, 1)}•••@
              {profile.data.email.split('@').at(-1)}
            </p>
          )}
          <fieldset disabled={pending} className="min-w-0 space-y-4">
            <Editor
              values={values}
              change={(v) => {
                action.clear()
                setCurrent(v)
              }}
            />
            <div className="flex flex-wrap gap-3">
              <Button
                disabled={!valid(values) || !!(receipt.pending && !receipt.absent)}
                busy={action.busy === 'create'}
                onClick={() =>
                  receipt.send(
                    (requestKey, signal) =>
                      action.account.request(base, detail, {
                        method: 'POST',
                        json: { ...values, requestKey },
                        signal,
                        retryUnauthorized: false,
                      }),
                    done,
                  )
                }
              >
                {receipt.pending ? 'Gửi lại yêu cầu tạo' : 'Lưu bản nháp'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  close()
                  setCurrent(undefined)
                }}
              >
                Đóng biểu mẫu
              </Button>
            </div>
          </fieldset>
        </>
      )}
      <CourseNavigationDialog blocker={blocker} busy={pending} />
    </>
  )
}
