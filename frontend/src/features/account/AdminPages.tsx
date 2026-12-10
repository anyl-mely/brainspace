import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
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
  listAuditSchema,
  listUsersSchema,
  type AdminPatch,
  type AdminUser,
  type AuditEvent,
  type Pagination,
  courseAnalyticsSchema,
  courseAuditSchema,
} from './admin-data'

function QueryError({ error, retry }: { error: unknown; retry: () => void }) {
  return error ? (
    <div className="space-y-2">
      <Alert tone="error">{describeError(error)}</Alert>
      <Button variant="secondary" onClick={retry}>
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
    <div className="space-y-5">
      <PageHeader title={title} description={description} />
      {children}
    </div>
  )
}
function MetricGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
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
        <Link
          className="rounded-lg bg-indigo-600 px-4 py-3 text-sm font-semibold text-white"
          to="/admin/users"
        >
          Quản lý người dùng
        </Link>
        <Link
          className="rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold"
          to="/admin/audit-logs"
        >
          Nhật ký quản trị
        </Link>
        <Button
          variant="secondary"
          busy={query.isFetching || courseQuery.isFetching}
          onClick={() => {
            void query.refetch()
            void courseQuery.refetch()
          }}
        >
          Làm mới số liệu
        </Button>
      </div>
      {query.isPending && <LoadingState label="Đang tải thống kê…" />}
      <QueryError
        error={query.error}
        retry={() => {
          void query.refetch()
        }}
      />
      {data && (
        <>
          <p className="text-xs text-slate-600">
            Cập nhật: {formatAdminDate(new Date(query.dataUpdatedAt).toISOString())}. Tài khoản hoạt
            động là tài khoản được phép sử dụng hệ thống, không phải số người đang trực tuyến.
          </p>
          <MetricGroup title="Tài khoản">
            <MetricCard label="Tổng tài khoản" value={data.users} />
            <MetricCard label="Tài khoản hoạt động" value={data.activeUsers} />
            <MetricCard label="Tài khoản bị khóa" value={data.users - data.activeUsers} />
            <MetricCard label="Giảng viên" value={data.instructors} />
          </MetricGroup>
          <MetricGroup title="Tài nguyên học tập">
            <MetricCard label="Tổng khóa học" value={courseQuery.data?.total ?? data.courses} />
            <MetricCard label="Tài liệu (không gồm đang xóa)" value={data.documents} />
          </MetricGroup>
          {courseQuery.isPending && <LoadingState label="Đang tải thống kê trạng thái khóa học…" />}
          {courseQuery.data && (
            <MetricGroup title="Trạng thái khóa học">
              <MetricCard label="Đã xuất bản" value={courseQuery.data.published} />
              <MetricCard label="Chờ kiểm duyệt" value={courseQuery.data.pending} />
              <MetricCard label="Bản nháp" value={courseQuery.data.draft} />
              <MetricCard label="Bị từ chối" value={courseQuery.data.rejected} />
              <MetricCard label="Lưu trữ" value={courseQuery.data.archived} />
            </MetricGroup>
          )}
          <QueryError
            error={courseQuery.error}
            retry={() => {
              void courseQuery.refetch()
            }}
          />
          <MetricGroup title="Sử dụng AI">
            <MetricCard label="Yêu cầu AI đã ghi nhận" value={data.aiRequests} />
            <MetricCard label="Token AI đã ghi nhận" value={data.aiTokens} />
          </MetricGroup>
        </>
      )}
    </AdminPage>
  )
}
function PageControls({
  pagination,
  onPage,
  busy,
}: {
  pagination: Pagination
  onPage: (page: number) => void
  busy: boolean
}) {
  const pages = Math.max(1, Math.ceil(pagination.total / pagination.limit))
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-600">Tổng: {pagination.total.toLocaleString('vi-VN')}</p>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          disabled={busy || pagination.page <= 1}
          onClick={() => onPage(pagination.page - 1)}
        >
          Trước
        </Button>
        <span className="text-sm">
          Trang {pagination.page}/{pages}
        </span>
        <Button
          variant="secondary"
          disabled={busy || pagination.page >= pages}
          onClick={() => onPage(pagination.page + 1)}
        >
          Sau
        </Button>
      </div>
    </div>
  )
}
function UserDetails({ user, close }: { user: AdminUser; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [user.id])
  return (
    <Panel>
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
      <dl className="grid gap-3 break-all text-sm sm:grid-cols-2">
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
      </Panel>
      {success && <Alert tone="success">{success}</Alert>}
      {details && <UserDetails user={details} close={() => setSelected(null)} />}
      <Panel>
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
                onDetails={setSelected}
                onChange={choose}
              />
            )}
            <PageControls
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
          danger={pending.patch.status === 'LOCKED' || pending.patch.role === 'STUDENT'}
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
function AccountAuditLogPanel() {
  const account = useAccount()
  const auth = useAuth()
  const [params, setParams] = useSearchParams()
  // The detail link supplies an initial, validated filter. An invalid hint is ignored and flagged.
  const initialTarget = params.get('targetId') ?? ''
  const [actorId, setActorId] = useState('')
  const [targetId, setTargetId] = useState(initialTarget)
  const [action, setAction] = useState('')
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const validId = (id: string) => !id || z.uuid().safeParse(id.trim()).success
  const [filters, setFilters] = useState<Record<string, string>>(() => ({
    ...(validId(initialTarget) && initialTarget ? { targetId: initialTarget } : {}),
  }))
  const [error, setError] = useState(validId(initialTarget) ? '' : 'ID tài khoản không hợp lệ.')
  const [page, setPage] = useState(1)
  const queryString = buildAdminQuery(page, filters)
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'admin-audit', queryString],
    queryFn: ({ signal }) =>
      account.request(`/admin/audit-logs?${queryString}`, listAuditSchema, { signal }),
    enabled: auth.status === 'authenticated' && auth.user.role === 'ADMIN',
  })
  return (
    <div className="space-y-5">
      <Panel>
        <form
          className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!validId(actorId) || !validId(targetId)) {
              setError('ID người thực hiện hoặc tài khoản đích không hợp lệ.')
              return
            }
            if (from && through && from > through) {
              setError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.')
              return
            }
            setError('')
            setPage(1)
            setFilters({
              actorId: actorId.trim(),
              targetId: targetId.trim(),
              action,
              ...dateWindow(from, through),
            })
            setParams(targetId.trim() ? { targetId: targetId.trim() } : {}, { replace: true })
          }}
        >
          <label className="text-sm font-medium">
            Hành động
            <SelectInput value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">Tất cả hành động</option>
              {auditActionSchema.options.map((value) => (
                <option key={value} value={value}>
                  {auditActionLabel[value]}
                </option>
              ))}
            </SelectInput>
          </label>
          <label className="text-sm font-medium">
            ID người thực hiện
            <TextInput
              value={actorId}
              maxLength={36}
              onChange={(e) => setActorId(e.target.value)}
              placeholder="UUID"
            />
          </label>
          <label className="text-sm font-medium">
            ID tài khoản đích
            <TextInput
              value={targetId}
              maxLength={36}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="UUID"
            />
          </label>
          <label className="text-sm font-medium">
            Từ ngày
            <TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="text-sm font-medium">
            Đến hết ngày
            <TextInput type="date" value={through} onChange={(e) => setThrough(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">Áp dụng bộ lọc</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setActorId('')
                setTargetId('')
                setAction('')
                setFrom('')
                setThrough('')
                setFilters({})
                setPage(1)
                setError('')
                setParams({}, { replace: true })
              }}
            >
              Xóa lọc
            </Button>
          </div>
        </form>
        {error && <Alert tone="error">{error}</Alert>}
        <p className="text-xs text-slate-500">
          Ngày giờ hiển thị theo múi giờ trình duyệt. Bộ lọc gửi khoảng thời gian UTC đến server.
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
              <div className="overflow-x-auto">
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
                          {formatAdminDate(event.createdAt)}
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
              pagination={query.data.pagination}
              busy={query.isFetching}
              onPage={setPage}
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
  const [page, setPage] = useState(1)
  const queryString = new URLSearchParams({ page: String(page), limit: '20' }).toString()
  const query = useQuery({
    queryKey: ['account', auth.user?.id, 'course-audit', queryString],
    queryFn: ({ signal }) =>
      account.request(`/admin/course-audit-logs?${queryString}`, courseAuditSchema, { signal }),
    enabled: auth.status === 'authenticated' && auth.user.role === 'ADMIN',
  })
  const statusLabels: Record<'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED' | 'ARCHIVED', string> =
    {
      DRAFT: 'Bản nháp',
      PENDING: 'Chờ kiểm duyệt',
      PUBLISHED: 'Đã xuất bản',
      REJECTED: 'Bị từ chối',
      ARCHIVED: 'Đã lưu trữ',
    }
  function actionLabel(before: keyof typeof statusLabels, after: keyof typeof statusLabels) {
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
          Lịch sử phê duyệt, từ chối, lưu trữ và khôi phục khóa học. Nhật ký tài khoản được lưu trữ
          riêng.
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
              <div className="overflow-x-auto">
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
                          {formatAdminDate(event.createdAt)}
                        </td>
                        <td className="p-3">
                          <p className="font-medium">
                            {event.actorDisplayName ?? 'Tài khoản không còn tồn tại'}
                          </p>
                          <p className="text-xs text-slate-500">
                            {roleLabel(event.actorRole)} · {event.actorId}
                          </p>
                        </td>
                        <td className="max-w-56 p-3">
                          <p className="font-medium">{event.courseTitle}</p>
                          <p className="break-all text-xs text-slate-500">{event.courseId}</p>
                        </td>
                        <td className="p-3">
                          <p className="font-medium">
                            {actionLabel(event.beforeStatus, event.afterStatus)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {statusLabels[event.beforeStatus]} → {statusLabels[event.afterStatus]}
                          </p>
                        </td>
                        <td className="max-w-64 whitespace-pre-wrap break-words p-3">
                          {event.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PageControls
              pagination={query.data.pagination}
              busy={query.isFetching}
              onPage={setPage}
            />
          </>
        )}
      </Panel>
    </div>
  )
}

export function AdminAuditPage() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('scope') === 'courses' ? 'courses' : 'accounts'
  function selectTab(next: 'accounts' | 'courses') {
    setParams(next === 'courses' ? { scope: 'courses' } : {}, { replace: true })
  }
  return (
    <AdminPage
      title="Nhật ký quản trị"
      description="Tra cứu lịch sử thay đổi tài khoản và vòng đời khóa học. Các nguồn nhật ký được lưu trữ riêng và hiển thị thống nhất."
    >
      <div role="tablist" aria-label="Loại nhật ký" className="flex flex-wrap gap-2">
        <Button
          role="tab"
          aria-selected={tab === 'accounts'}
          variant={tab === 'accounts' ? 'primary' : 'secondary'}
          onClick={() => selectTab('accounts')}
        >
          Tài khoản
        </Button>
        <Button
          role="tab"
          aria-selected={tab === 'courses'}
          variant={tab === 'courses' ? 'primary' : 'secondary'}
          onClick={() => selectTab('courses')}
        >
          Khóa học
        </Button>
      </div>
      {tab === 'accounts' ? <AccountAuditLogPanel /> : <CourseAuditLogPanel />}
    </AdminPage>
  )
}
