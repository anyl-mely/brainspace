import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  Alert,
  Avatar,
  Button,
  EmptyState,
  LoadingState,
  MetricCard,
  PageHeader,
  Panel,
  RoleBadge,
  SelectInput,
  StatusBadge,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import {
  cx,
  focusRing,
  primaryLinkClass,
  secondaryLinkClass,
  strongFieldBorders,
  tableScrollClass,
} from '../../components/ui/styles'
import { AdminUsersTable } from './AdminUsersTable'
import { roleLabel, statusLabel } from '../../locales/vi-labels'
import { describeError, roleSchema, statusSchema } from '../auth/account.api'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import {
  adminUserSchema,
  analyticsSchema,
  auditActionLabel,
  auditActionSchema,
  buildAdminQuery,
  dateWindow,
  formatAdminDate,
  readAdminPage,
  listAuditSchema,
  listUsersSchema,
  type AdminPatch,
  type AdminUser,
  type AuditEvent,
  type Pagination,
} from './admin-data'
import { auditSchema, courseAnalyticsSchema, courseStatusLabel } from '../course/course-data'
import { CourseStatus } from '../course/CourseShared'

function QueryError({ error, retry, busy }: { error: unknown; retry: () => void; busy?: boolean }) {
  return error ? (
    <div className="space-y-2">
      <Alert tone="error">{describeError(error)}</Alert>
      <Button variant="secondary" onClick={retry} busy={busy}>
        Thử lại
      </Button>
    </div>
  ) : null
}
function AdminPage({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className={cx('space-y-5', strongFieldBorders)}>
      <PageHeader title={title} description={description} />
      {children}
    </div>
  )
}
function MetricGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
    </section>
  )
}

function AnalyticsSection({
  title,
  pending,
  fetching,
  error,
  updatedAt,
  retry,
  children,
}: {
  title: string
  pending: boolean
  fetching: boolean
  error: unknown
  updatedAt: number
  retry: () => void
  children?: ReactNode
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={heading} className="text-lg font-semibold text-slate-900">
          {title}
        </h2>
        {!error && (
          <Button variant="secondary" busy={fetching} onClick={retry}>
            Làm mới {title.toLocaleLowerCase('vi-VN')}
          </Button>
        )}
      </div>
      {pending && <LoadingState label={`Đang tải ${title.toLocaleLowerCase('vi-VN')}…`} />}
      <QueryError error={error} retry={retry} busy={fetching} />
      {updatedAt > 0 && (
        <p className="text-xs text-slate-600">
          {error ? 'Lần cập nhật thành công gần nhất' : 'Cập nhật'}:{' '}
          {formatAdminDate(new Date(updatedAt).toISOString())}
        </p>
      )}
      {children}
    </section>
  )
}
export function AdminDashboardPage() {
  const account = useAccount()
  const auth = useAuth()
  const enabled = auth.status === 'authenticated' && auth.user.role === 'ADMIN'
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'admin-analytics'],
    queryFn: ({ signal }) => account.request('/admin/analytics', analyticsSchema, { signal }),
    enabled,
  })
  const courseQuery = useQuery({
    queryKey: ['account', auth.user?.id, 'admin-course-analytics'],
    queryFn: ({ signal }) =>
      account.request('/admin/course-analytics', courseAnalyticsSchema, { signal }),
    enabled,
  })
  const data = query.data
  return (
    <AdminPage
      title="Tổng quan quản trị"
      description="Số liệu tổng hợp thực tế. Không truy cập nội dung học tập riêng tư."
    >
      <div className="flex flex-wrap gap-2">
        <Link className={primaryLinkClass} to="/admin/courses">
          Kiểm duyệt khóa học
        </Link>
        <Link className={secondaryLinkClass} to="/admin/users">
          Quản lý người dùng
        </Link>
        <Link className={secondaryLinkClass} to="/admin/audit-logs">
          Nhật ký quản trị
        </Link>
      </div>
      <AnalyticsSection
        title="Thống kê chung"
        pending={query.isPending}
        fetching={query.isFetching}
        error={query.error}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      >
        {data && (
          <>
            <MetricGroup title="Tài khoản">
              <MetricCard label="Tổng tài khoản" value={data.users} />
              <MetricCard label="Tài khoản hoạt động" value={data.activeUsers} />
              <MetricCard label="Tài khoản bị khóa" value={data.users - data.activeUsers} />
              <MetricCard label="Giảng viên" value={data.instructors} />
            </MetricGroup>
            <p className="text-xs text-slate-600">
              Số tài khoản có trạng thái hoạt động bao gồm cả người đang ngoại tuyến.
            </p>
            <MetricGroup title="Tài nguyên học tập">
              {!courseQuery.data && (
                <MetricCard label="Tổng khóa học (thống kê chung)" value={data.courses} />
              )}
              <MetricCard label="Tài liệu (không gồm đang xóa)" value={data.documents} />
            </MetricGroup>
            <MetricGroup title="Sử dụng AI">
              <MetricCard label="Yêu cầu AI đã ghi nhận" value={data.aiRequests} />
              <MetricCard label="Token AI đã ghi nhận" value={data.aiTokens} />
            </MetricGroup>
          </>
        )}
      </AnalyticsSection>
      <AnalyticsSection
        title="Trạng thái khóa học"
        pending={courseQuery.isPending}
        fetching={courseQuery.isFetching}
        error={courseQuery.error}
        updatedAt={courseQuery.dataUpdatedAt}
        retry={() => void courseQuery.refetch()}
      >
        {courseQuery.data && (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <MetricCard label="Tổng khóa học" value={courseQuery.data.total} />
            <MetricCard label="Chờ kiểm duyệt" value={courseQuery.data.pending} />
            <MetricCard label="Đã xuất bản" value={courseQuery.data.published} />
            <MetricCard label="Bản nháp" value={courseQuery.data.draft} />
            <MetricCard label="Bị từ chối" value={courseQuery.data.rejected} />
            <MetricCard label="Đã lưu trữ" value={courseQuery.data.archived} />
          </div>
        )}
      </AnalyticsSection>
    </AdminPage>
  )
}
function PageControls({
  pagination,
  onPage,
  busy,
  label,
  maxPage = 100000,
}: {
  pagination: Pagination
  onPage: (page: number) => void
  busy: boolean
  label: string
  maxPage?: number
}) {
  const pages = Math.min(maxPage, Math.max(1, Math.ceil(pagination.total / pagination.limit)))
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-600" role="status">
        {pagination.total.toLocaleString('vi-VN')} kết quả · Trang {pagination.page}/{pages}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          disabled={busy || pagination.page <= 1}
          onClick={() => onPage(pagination.page - 1)}
        >
          Trước
        </Button>
        <Button
          variant="secondary"
          disabled={busy || pagination.page >= pages}
          onClick={() => onPage(pagination.page + 1)}
        >
          Sau
        </Button>
      </div>
    </nav>
  )
}
function UserDetails({
  user,
  close,
  restoreFocus,
}: {
  user: AdminUser
  close: () => void
  restoreFocus: () => void
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    const panel = heading.current?.closest('[data-user-details]')
    heading.current?.focus()
    return () => {
      if (panel?.contains(document.activeElement)) {
        // The opener can be removed later in the same table update.
        queueMicrotask(() => {
          if (document.activeElement === document.body) restoreFocus()
        })
      }
    }
  }, [user.id, restoreFocus])
  return (
    <Panel data-user-details>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 ref={heading} tabIndex={-1} className="font-semibold">
          Chi tiết tài khoản
        </h2>
        <Button variant="secondary" onClick={close}>
          Đóng chi tiết
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <Avatar name={user.displayName} />
        <div className="min-w-0 break-words">
          <p className="font-semibold">{user.displayName}</p>
          <p className="text-sm text-slate-600">{user.email}</p>
        </div>
      </div>
      <dl className="grid gap-3 text-sm wrap-anywhere sm:grid-cols-2">
        <div>
          <dt className="text-slate-500">ID tài khoản</dt>
          <dd>{user.id}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Vai trò / trạng thái</dt>
          <dd>
            <RoleBadge role={user.role} /> <StatusBadge status={user.status} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Email</dt>
          <dd>
            {user.emailVerifiedAt
              ? `Đã xác thực · ${formatAdminDate(user.emailVerifiedAt)}`
              : 'Chưa xác thực'}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Ngày tạo</dt>
          <dd>{formatAdminDate(user.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Cập nhật gần nhất</dt>
          <dd>{formatAdminDate(user.updatedAt)}</dd>
        </div>
      </dl>
      <Link
        className="text-sm font-semibold text-indigo-700 underline"
        to={`/admin/audit-logs?targetId=${encodeURIComponent(user.id)}`}
      >
        Xem nhật ký của tài khoản
      </Link>
    </Panel>
  )
}
type PendingChange = { user: AdminUser; patch: AdminPatch }
export function AdminUsersPage() {
  const account = useAccount()
  const auth = useAuth()
  const queryClient = useQueryClient()
  const detailsOpener = useRef<HTMLButtonElement>(null)
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const restoreDetailsFocus = useCallback(() => {
    const opener = detailsOpener.current
    if (opener?.isConnected && !opener.disabled) opener.focus()
    else resultsHeading.current?.focus()
  }, [])
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('createdAt:desc')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingChange | null>(null)
  const [success, setSuccess] = useState('')
  const [mutationError, setMutationError] = useState('')
  const queryString = buildAdminQuery(page, { search, role, status, sort })
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'admin-users', queryString],
    queryFn: ({ signal }) =>
      account.request(`/admin/users?${queryString}`, listUsersSchema, { signal }),
    enabled: auth.status === 'authenticated' && auth.user.role === 'ADMIN',
  })
  const mutation = useMutation({
    mutationFn: ({ user, patch }: PendingChange) =>
      account.request(`/admin/users/${user.id}`, adminUserSchema, {
        method: 'PATCH',
        json: { ...patch, expectedUpdatedAt: user.updatedAt },
      }),
    onSuccess: async () => {
      setPending(null)
      setMutationError('')
      setSuccess('Đã cập nhật tài khoản.')
      await Promise.all(
        ['admin-users', 'admin-analytics', 'admin-audit'].map((key) =>
          queryClient.invalidateQueries({ queryKey: ['account', auth.user?.id, key] }),
        ),
      )
    },
    onError: async (error) => {
      setMutationError(
        `${describeError(error)} Hãy đóng hộp thoại và kiểm tra lại dữ liệu trước khi thử lại.`,
      )
      await queryClient.invalidateQueries({ queryKey: ['account', auth.user?.id, 'admin-users'] })
    },
  })
  const details = query.data?.items.find((user) => user.id === selected)
  const resetPage = () => {
    setPage(1)
    setSelected(null)
    setSuccess('')
  }
  const choose = (user: AdminUser, patch: AdminPatch) => {
    setSuccess('')
    setMutationError('')
    setPending({ user, patch })
  }
  return (
    <AdminPage
      title="Quản lý người dùng"
      description="Tìm kiếm tài khoản, xem thông tin và xác nhận trước khi thay đổi quyền hoặc trạng thái."
    >
      <Alert tone="info">
        Học viên chỉ được cấp quyền giảng viên sau khi hồ sơ được duyệt.{' '}
        <Link className="font-semibold underline" to="/admin/instructor-applications">
          Duyệt hồ sơ giảng viên
        </Link>
      </Alert>
      <Panel>
        <form
          className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault()
            setSearch(draft.trim())
            resetPage()
          }}
        >
          <label className="text-sm font-medium">
            Tìm kiếm
            <TextInput
              value={draft}
              maxLength={150}
              placeholder="Tên hoặc email"
              aria-describedby="admin-user-search-help"
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <label className="text-sm font-medium">
            Vai trò
            <SelectInput
              value={role}
              onChange={(e) => {
                setRole(e.target.value)
                resetPage()
              }}
            >
              <option value="">Tất cả vai trò</option>
              {roleSchema.options.map((value) => (
                <option key={value} value={value}>
                  {roleLabel(value)}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="text-sm font-medium">
            Trạng thái
            <SelectInput
              value={status}
              onChange={(e) => {
                setStatus(e.target.value)
                resetPage()
              }}
            >
              <option value="">Tất cả trạng thái</option>
              {statusSchema.options.map((value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="text-sm font-medium">
            Sắp xếp
            <SelectInput
              value={sort}
              onChange={(e) => {
                setSort(e.target.value)
                resetPage()
              }}
            >
              <option value="createdAt:desc">Mới nhất</option>
              <option value="createdAt:asc">Cũ nhất</option>
              <option value="email:asc">Email A–Z</option>
              <option value="email:desc">Email Z–A</option>
            </SelectInput>
          </label>
          <p
            id="admin-user-search-help"
            className="text-sm text-slate-600 sm:col-span-2 xl:col-span-4"
          >
            Nhấn Tìm kiếm để áp dụng từ khóa. Vai trò, trạng thái và sắp xếp áp dụng ngay.
          </p>
          <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-4">
            <Button type="submit">Tìm kiếm</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setDraft('')
                setSearch('')
                setRole('')
                setStatus('')
                setSort('createdAt:desc')
                resetPage()
              }}
            >
              Xóa bộ lọc
            </Button>
            <Button
              variant="secondary"
              busy={query.isFetching}
              onClick={() => {
                void query.refetch()
              }}
            >
              Làm mới
            </Button>
          </div>
        </form>
        <p className="text-sm text-slate-600" role="status">
          Từ khóa đang áp dụng:{' '}
          <span className="font-medium wrap-anywhere">{search || 'Tất cả tài khoản'}</span>
        </p>
      </Panel>
      {success && <Alert tone="success">{success}</Alert>}
      {details && (
        <UserDetails
          user={details}
          restoreFocus={restoreDetailsFocus}
          close={() => {
            setSelected(null)
            restoreDetailsFocus()
          }}
        />
      )}
      <Panel>
        <h2 ref={resultsHeading} tabIndex={-1} className={cx('font-semibold', focusRing)}>
          Danh sách tài khoản
        </h2>
        {query.isPending && <LoadingState label="Đang tải tài khoản…" />}
        <QueryError
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
        {query.data && (
          <>
            {query.data.items.length === 0 ? (
              <EmptyState
                title="Không tìm thấy tài khoản phù hợp."
                description="Thử đổi bộ lọc hoặc quay lại trang trước."
              />
            ) : (
              <AdminUsersTable
                users={query.data.items}
                currentUserId={auth.user?.id}
                busy={mutation.isPending}
                onDetails={(id) => {
                  const opener = document.activeElement
                  detailsOpener.current = opener instanceof HTMLButtonElement ? opener : null
                  setSelected(id)
                }}
                onChange={choose}
              />
            )}
            <PageControls
              label="Phân trang người dùng"
              pagination={query.data.pagination}
              busy={query.isFetching}
              onPage={(value) => {
                setPage(value)
                setSelected(null)
              }}
            />
          </>
        )}
      </Panel>
      {pending && (
        <ConfirmationDialog
          title="Xác nhận thay đổi tài khoản"
          tone={
            pending.patch.status === 'LOCKED' || pending.patch.role === 'STUDENT'
              ? 'destructive'
              : 'primary'
          }
          fallbackFocus={resultsHeading}
          busy={mutation.isPending}
          error={mutationError}
          onCancel={() => {
            setPending(null)
            setMutationError('')
          }}
          onConfirm={() => {
            if (!mutation.isPending && !mutationError) mutation.mutate(pending)
          }}
        >
          <p className="font-semibold text-slate-900">
            {pending.user.displayName} · {pending.user.email}
          </p>
          {pending.patch.role && (
            <p>
              Vai trò: {roleLabel(pending.user.role)} → {roleLabel(pending.patch.role)}
            </p>
          )}
          {pending.patch.status && (
            <p>
              Trạng thái: {statusLabel(pending.user.status)} → {statusLabel(pending.patch.status)}
            </p>
          )}
          <p>
            Thay đổi quyền hoặc khóa tài khoản có thể thu hồi phiên đang hoạt động. Hành động thành
            công được ghi vào nhật ký quản trị.
          </p>
        </ConfirmationDialog>
      )}
    </AdminPage>
  )
}
function AuditChange({ event }: { event: AuditEvent }) {
  return (
    <div className="space-y-1 text-sm">
      {event.beforeRole !== event.afterRole && (
        <p>
          {roleLabel(event.beforeRole)} → {roleLabel(event.afterRole)}
        </p>
      )}
      {event.beforeStatus !== event.afterStatus && (
        <p>
          {statusLabel(event.beforeStatus)} → {statusLabel(event.afterStatus)}
        </p>
      )}
    </div>
  )
}
function AuditPerson({ name, id }: { name: string | null; id: string }) {
  return (
    <div className="max-w-48 break-words">
      <p className="font-medium">{name ?? 'Tài khoản không còn tồn tại'}</p>
      <p className="break-all text-xs text-slate-500">{id}</p>
    </div>
  )
}
function updateAuditParams(params: URLSearchParams, changes: Record<string, string>) {
  const next = new URLSearchParams(params)
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value)
    else next.delete(key)
  }
  return next
}

const auditFields = {
  actorId: '',
  targetId: '',
  action: '',
  fromDay: '',
  throughDay: '',
}
type AuditFilters = typeof auditFields
type AuditErrors = Partial<Record<keyof AuditFilters, string>>
const validUuid = (value: string) => !value || z.uuid().safeParse(value).success

function auditFilterErrors(filters: AuditFilters): AuditErrors {
  const errors: AuditErrors = {}
  if (!validUuid(filters.actorId)) errors.actorId = 'ID người thực hiện không hợp lệ.'
  if (!validUuid(filters.targetId)) errors.targetId = 'ID tài khoản đích không hợp lệ.'
  if (filters.fromDay && !z.iso.date().safeParse(filters.fromDay).success)
    errors.fromDay = 'Ngày bắt đầu không hợp lệ.'
  if (filters.throughDay && !z.iso.date().safeParse(filters.throughDay).success)
    errors.throughDay = 'Ngày kết thúc không hợp lệ.'
  if (
    !errors.fromDay &&
    !errors.throughDay &&
    filters.fromDay &&
    filters.throughDay &&
    filters.fromDay > filters.throughDay
  )
    errors.throughDay = 'Ngày kết thúc phải từ ngày bắt đầu trở đi.'
  return errors
}

function AccountAuditLogPanel() {
  const account = useAccount()
  const auth = useAuth()
  const [params, setParams] = useSearchParams()
  const inputId = useId()
  const action = auditActionSchema.safeParse(params.get('action'))
  const applied = {
    actorId: params.get('actorId')?.trim() ?? '',
    targetId: params.get('targetId')?.trim() ?? '',
    action: action.success ? action.data : '',
    fromDay: params.get('fromDay') ?? '',
    throughDay: params.get('throughDay') ?? '',
  }
  const source = JSON.stringify(applied)
  const [draft, setDraft] = useState({ source, fields: applied })
  if (draft.source !== source) setDraft({ source, fields: applied })
  const fields = draft.source === source ? draft.fields : applied
  const errorsInUrl = auditFilterErrors(applied)
  const [validation, setValidation] = useState<{ source: string; errors: AuditErrors } | null>(null)
  const errors = validation?.source === source ? validation.errors : errorsInUrl
  const page = readAdminPage(params.get('accountPage'), 100000)
  const filters = {
    actorId: errorsInUrl.actorId ? '' : applied.actorId,
    targetId: errorsInUrl.targetId ? '' : applied.targetId,
    action: applied.action,
    ...dateWindow(
      errorsInUrl.fromDay || errorsInUrl.throughDay ? '' : applied.fromDay,
      errorsInUrl.throughDay || errorsInUrl.fromDay ? '' : applied.throughDay,
    ),
  }
  const filterCount = Object.values(filters).filter(Boolean).length
  const queryString = buildAdminQuery(page, filters)
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'admin-audit', queryString],
    queryFn: ({ signal }) =>
      account.request(`/admin/audit-logs?${queryString}`, listAuditSchema, { signal }),
    enabled: auth.status === 'authenticated' && auth.user.role === 'ADMIN',
  })

  function update(field: keyof AuditFilters, value: string) {
    setDraft({ source, fields: { ...fields, [field]: value } })
    setValidation({ source, errors: { ...errors, [field]: undefined } })
  }

  function apply(next: AuditFilters) {
    setDraft({ source, fields: next })
    setValidation(null)
    const nextParams = updateAuditParams(params, { ...next, accountPage: '' })
    if (nextParams.toString() !== params.toString()) setParams(nextParams)
  }

  return (
    <div className="space-y-5">
      <Panel>
        <form
          className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault()
            const next = {
              ...fields,
              actorId: fields.actorId.trim(),
              targetId: fields.targetId.trim(),
            }
            const issues = auditFilterErrors(next)
            const firstInvalid = Object.keys(issues)[0]
            if (firstInvalid) {
              setValidation({ source, errors: issues })
              const input = event.currentTarget.elements.namedItem(firstInvalid)
              if (input instanceof HTMLElement) input.focus()
              return
            }
            apply(next)
          }}
        >
          <label className="text-sm font-medium">
            Hành động
            <SelectInput value={fields.action} onChange={(e) => update('action', e.target.value)}>
              <option value="">Tất cả hành động</option>
              {auditActionSchema.options.map((value) => (
                <option key={value} value={value}>
                  {auditActionLabel[value]}
                </option>
              ))}
            </SelectInput>
          </label>
          {(
            [
              ['actorId', 'ID người thực hiện'],
              ['targetId', 'ID tài khoản đích'],
              ['fromDay', 'Từ ngày'],
              ['throughDay', 'Đến hết ngày'],
            ] as const
          ).map(([field, label]) => {
            const isId = field === 'actorId' || field === 'targetId'
            const hintId = `${inputId}-${field}`
            return (
              <div key={field} className="min-w-0">
                <label htmlFor={`${hintId}-input`} className="text-sm font-medium">
                  {label}
                </label>
                <TextInput
                  id={`${hintId}-input`}
                  name={field}
                  type={isId ? 'text' : 'date'}
                  value={fields[field]}
                  maxLength={isId ? 36 : undefined}
                  placeholder={isId ? 'UUID' : undefined}
                  onChange={(e) => update(field, e.target.value)}
                  aria-invalid={!!errors[field] || undefined}
                  aria-describedby={errors[field] ? hintId : undefined}
                />
                {errors[field] && (
                  <p id={hintId} role="alert" className="mt-1 text-xs text-red-800">
                    {errors[field]}
                  </p>
                )}
              </div>
            )
          })}
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Áp dụng bộ lọc</Button>
            <Button variant="secondary" onClick={() => apply(auditFields)}>
              Xóa lọc
            </Button>
          </div>
        </form>
        <p className="text-xs text-slate-500">
          Khoảng ngày tính theo múi giờ trình duyệt và bao gồm hết ngày kết thúc.
        </p>
        <p role="status" className="text-sm text-slate-600">
          {filterCount
            ? `Đang áp dụng ${filterCount} bộ lọc.`
            : 'Đang xem toàn bộ nhật ký tài khoản.'}{' '}
          {JSON.stringify(fields) !== source && 'Có thay đổi chưa áp dụng.'}
        </p>
      </Panel>
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Lịch sử thay đổi</h2>
          <Button
            variant="secondary"
            busy={query.isFetching}
            onClick={() => {
              void query.refetch()
            }}
          >
            Làm mới
          </Button>
        </div>
        {query.isPending && <LoadingState label="Đang tải nhật ký…" />}
        <QueryError
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
        {query.data && (
          <>
            {query.data.items.length === 0 ? (
              <EmptyState
                title="Chưa có nhật ký phù hợp."
                description="Nhật ký chỉ ghi nhận thay đổi thành công từ khi tính năng được triển khai."
              />
            ) : (
              <div
                className={cx(tableScrollClass, focusRing)}
                role="region"
                aria-label="Bảng nhật ký tài khoản"
                tabIndex={0}
              >
                <table className="w-full min-w-[750px] text-left text-sm">
                  <caption className="sr-only">Nhật ký thay đổi tài khoản</caption>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      {[
                        'Thời gian',
                        'Người thực hiện',
                        'Tài khoản đích',
                        'Hành động',
                        'Thay đổi trước → sau',
                      ].map((label) => (
                        <th key={label} scope="col" className="p-3">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((event) => (
                      <tr key={event.id} className="border-b border-slate-100 align-top">
                        <td className="p-3 whitespace-nowrap">
                          <time dateTime={event.createdAt}>{formatAdminDate(event.createdAt)}</time>
                        </td>
                        <td className="p-3">
                          <AuditPerson name={event.actorDisplayName} id={event.actorId} />
                        </td>
                        <td className="p-3">
                          <AuditPerson name={event.targetDisplayName} id={event.targetId} />
                        </td>
                        <td className="p-3">{auditActionLabel[event.action]}</td>
                        <td className="p-3">
                          <AuditChange event={event} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PageControls
              label="Phân trang nhật ký tài khoản"
              pagination={query.data.pagination}
              busy={query.isFetching}
              onPage={(next) =>
                setParams(
                  updateAuditParams(params, { accountPage: next === 1 ? '' : String(next) }),
                )
              }
            />
          </>
        )}
      </Panel>
    </div>
  )
}

function CourseAuditLogPanel() {
  const account = useAccount()
  const auth = useAuth()
  const [params, setParams] = useSearchParams()
  const courseInput = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const fromUrl = params.get('courseId')?.trim() ?? ''
  const courseId = validUuid(fromUrl) ? fromUrl : ''
  const initial = { source: fromUrl, value: fromUrl, invalid: !validUuid(fromUrl) }
  const [draft, setDraft] = useState(initial)
  if (draft.source !== fromUrl) setDraft(initial)
  const field = draft.source === fromUrl ? draft : initial
  const page = readAdminPage(params.get('page'), 1000)
  const queryString = buildAdminQuery(page, { courseId })
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'course-audit', queryString],
    queryFn: ({ signal }) =>
      account.request(`/admin/course-audit-logs?${queryString}`, auditSchema, { signal }),
    enabled: auth.status === 'authenticated' && auth.user.role === 'ADMIN',
  })
  function apply(value: string) {
    const next = updateAuditParams(params, { courseId: value, page: '' })
    setDraft({ source: fromUrl, value, invalid: false })
    if (next.toString() !== params.toString()) setParams(next)
  }
  function actionLabel(
    before: keyof typeof courseStatusLabel,
    after: keyof typeof courseStatusLabel,
  ) {
    if (before === 'PENDING' && after === 'PUBLISHED') return 'Phê duyệt khóa học'
    if (before === 'PENDING' && after === 'REJECTED') return 'Từ chối khóa học'
    if (after === 'ARCHIVED') return 'Lưu trữ khóa học'
    if (before === 'ARCHIVED' && after === 'DRAFT') return 'Khôi phục khóa học'
    return 'Thay đổi vòng đời khóa học'
  }
  return (
    <div className="space-y-4">
      <Panel>
        <p className="text-sm text-slate-600">
          Tra cứu các lần phê duyệt, từ chối, lưu trữ và khôi phục khóa học.
        </p>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            const value = field.value.trim()
            if (!validUuid(value)) {
              setDraft({ ...field, invalid: true })
              courseInput.current?.focus()
              return
            }
            apply(value)
          }}
        >
          <div className="min-w-0 flex-1 basis-48">
            <label htmlFor={`${errorId}-course`} className="text-sm font-medium">
              ID khóa học
            </label>
            <TextInput
              ref={courseInput}
              id={`${errorId}-course`}
              maxLength={36}
              value={field.value}
              aria-invalid={field.invalid || undefined}
              aria-describedby={field.invalid ? errorId : undefined}
              onChange={(event) =>
                setDraft({ source: fromUrl, value: event.target.value, invalid: false })
              }
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Áp dụng bộ lọc</Button>
            <Button variant="secondary" onClick={() => apply('')}>
              Xóa lọc
            </Button>
          </div>
        </form>
        {field.invalid && (
          <p id={errorId} role="alert" className="text-sm text-red-800">
            ID khóa học không hợp lệ.
          </p>
        )}
        <p role="status" className="text-sm text-slate-600 wrap-anywhere">
          {courseId
            ? `Đang lọc theo khóa học ${courseId}.`
            : 'Đang xem nhật ký của tất cả khóa học.'}
        </p>
      </Panel>
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Lịch sử khóa học</h2>
          <Button
            variant="secondary"
            busy={query.isFetching}
            onClick={() => {
              void query.refetch()
            }}
          >
            Làm mới
          </Button>
        </div>
        {query.isPending && <LoadingState label="Đang tải nhật ký khóa học…" />}
        <QueryError
          error={query.error}
          retry={() => {
            void query.refetch()
          }}
        />
        {query.data && (
          <>
            {query.data.items.length === 0 ? (
              <EmptyState
                title="Chưa có hoạt động quản trị khóa học."
                description="Các quyết định và thao tác vòng đời thành công sẽ xuất hiện tại đây."
              />
            ) : (
              <div
                className={cx(tableScrollClass, focusRing)}
                role="region"
                aria-label="Bảng nhật ký khóa học"
                tabIndex={0}
              >
                <table className="w-full min-w-[850px] text-left text-sm">
                  <caption className="sr-only">Nhật ký khóa học</caption>
                  <thead className="bg-slate-50">
                    <tr>
                      {['Thời gian', 'Người thực hiện', 'Khóa học', 'Hành động', 'Lý do'].map(
                        (label) => (
                          <th key={label} scope="col" className="p-3">
                            {label}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.items.map((event) => (
                      <tr key={event.id} className="border-b border-slate-100 align-top">
                        <td className="whitespace-nowrap p-3">
                          <time dateTime={event.createdAt}>{formatAdminDate(event.createdAt)}</time>
                        </td>
                        <td className="p-3">
                          <p className="font-medium">
                            {event.actorDisplayName ?? 'Tài khoản không còn tồn tại'}
                          </p>
                          <p className="text-xs text-slate-500 wrap-anywhere">
                            {roleLabel(event.actorRole)} · {event.actorId}
                          </p>
                        </td>
                        <td className="max-w-56 p-3">
                          <p className="font-medium wrap-anywhere">{event.courseTitle}</p>
                          <p className="break-all text-xs text-slate-500">{event.courseId}</p>
                        </td>
                        <td className="p-3">
                          <p className="font-medium">
                            {actionLabel(event.beforeStatus, event.afterStatus)}
                          </p>
                          <p className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                            <span className="text-slate-600">
                              {courseStatusLabel[event.beforeStatus]} →
                            </span>
                            <CourseStatus status={event.afterStatus} />
                          </p>
                        </td>
                        <td className="max-w-64 whitespace-pre-wrap wrap-anywhere p-3">
                          {event.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PageControls
              label="Phân trang nhật ký khóa học"
              maxPage={1000}
              pagination={query.data.pagination}
              busy={query.isFetching}
              onPage={(next) =>
                setParams(updateAuditParams(params, { page: next === 1 ? '' : String(next) }))
              }
            />
          </>
        )}
      </Panel>
    </div>
  )
}

const auditTabs = [
  { value: 'accounts', label: 'Tài khoản' },
  { value: 'courses', label: 'Khóa học' },
] as const
type AuditScope = (typeof auditTabs)[number]['value']

export function CourseAuditRedirect() {
  const [params] = useSearchParams()
  return (
    <Navigate
      replace
      to={{
        pathname: '/admin/audit-logs',
        search: updateAuditParams(params, { scope: 'courses' }).toString(),
      }}
    />
  )
}

export function AdminAuditPage() {
  const [params, setParams] = useSearchParams()
  const tabsId = useId()
  const tabButtons = useRef<Partial<Record<AuditScope, HTMLButtonElement | null>>>({})
  const [focusedTab, setFocusedTab] = useState<AuditScope | null>(null)
  const tab = params.get('scope') === 'courses' ? 'courses' : 'accounts'
  function selectTab(next: AuditScope) {
    if (next !== tab)
      setParams(updateAuditParams(params, { scope: next === 'courses' ? 'courses' : '' }))
  }
  function navigateTabs(event: KeyboardEvent<HTMLButtonElement>, current: AuditScope) {
    const other = current === 'accounts' ? 'courses' : 'accounts'
    const next = { ArrowRight: other, ArrowLeft: other, Home: 'accounts', End: 'courses' } as const
    if (
      event.key === 'ArrowRight' ||
      event.key === 'ArrowLeft' ||
      event.key === 'Home' ||
      event.key === 'End'
    ) {
      event.preventDefault()
      tabButtons.current[next[event.key]]?.focus()
    }
  }
  return (
    <AdminPage
      title="Nhật ký quản trị"
      description="Tra cứu lịch sử thay đổi tài khoản và vòng đời khóa học. Các nguồn nhật ký được lưu trữ riêng và hiển thị thống nhất."
    >
      <div
        role="tablist"
        aria-label="Loại nhật ký"
        className="flex flex-wrap gap-2"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null)
        }}
      >
        {auditTabs.map(({ value, label }) => (
          <Button
            key={value}
            ref={(node) => {
              tabButtons.current[value] = node
            }}
            role="tab"
            id={`${tabsId}-tab-${value}`}
            aria-controls={`${tabsId}-panel-${value}`}
            aria-selected={tab === value}
            tabIndex={(focusedTab ?? tab) === value ? 0 : -1}
            variant={tab === value ? 'primary' : 'secondary'}
            onClick={() => selectTab(value)}
            onFocus={() => setFocusedTab(value)}
            onKeyDown={(event) => navigateTabs(event, value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {auditTabs.map(({ value }) => (
        <div
          key={value}
          role="tabpanel"
          id={`${tabsId}-panel-${value}`}
          aria-labelledby={`${tabsId}-tab-${value}`}
          hidden={tab !== value}
          tabIndex={0}
          className={focusRing}
        >
          {tab === value &&
            (value === 'accounts' ? <AccountAuditLogPanel /> : <CourseAuditLogPanel />)}
        </div>
      ))}
    </AdminPage>
  )
}
