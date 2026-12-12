import { Avatar, RoleBadge, StatusBadge } from '../../components/ui/primitives'
import { cx, focusRing, tableScrollClass } from '../../components/ui/styles'
import { AdminUserActions } from './AdminUserActions'
import { type AdminPatch, type AdminUser } from './admin-data'

const headings = ['Tài khoản', 'Vai trò', 'Trạng thái', 'Ngày tạo', 'Thao tác']
const dayFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function AdminUsersTable({
  users,
  currentUserId,
  busy,
  onDetails,
  onChange,
}: {
  users: AdminUser[]
  currentUserId: string | undefined
  busy: boolean
  onDetails: (id: string) => void
  onChange: (user: AdminUser, patch: AdminPatch) => void
}) {
  return (
    <div
      className={cx(tableScrollClass, focusRing)}
      role="region"
      aria-label="Bảng tài khoản"
      tabIndex={0}
    >
      <table className="w-full min-w-[690px] text-sm">
        <caption className="sr-only">Danh sách tài khoản</caption>
        <thead className="border-b border-slate-200 bg-slate-50 text-slate-700">
          <tr>
            {headings.map((label, index) => (
              <th
                key={label}
                scope="col"
                className={
                  index === 0 ? 'p-3 text-left align-middle' : 'p-3 text-center align-middle'
                }
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} className="border-b border-slate-100 align-middle">
              <td className="p-3 text-left align-middle">
                <div className="flex items-center gap-3">
                  <Avatar name={user.displayName} />
                  <div className="max-w-56 min-w-0 break-words">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="font-semibold">{user.displayName}</p>
                      {user.id === currentUserId && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                          Bạn
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600">{user.email}</p>
                    <p className="text-xs text-slate-500">
                      {user.emailVerifiedAt ? 'Email đã xác thực' : 'Email chưa xác thực'}
                    </p>
                  </div>
                </div>
              </td>
              <td className="p-3 text-center align-middle">
                <RoleBadge role={user.role} />
              </td>
              <td className="p-3 text-center align-middle">
                <StatusBadge status={user.status} />
              </td>
              <td className="p-3 text-center align-middle whitespace-nowrap">
                <time dateTime={user.createdAt} className="block tabular-nums">
                  <span className="block">{dayFormat.format(new Date(user.createdAt))}</span>
                  <span className="block text-xs text-slate-500">
                    {timeFormat.format(new Date(user.createdAt))}
                  </span>
                </time>
              </td>
              <td className="p-3 text-center align-middle">
                <AdminUserActions
                  user={user}
                  currentUserId={currentUserId}
                  busy={busy}
                  onDetails={() => onDetails(user.id)}
                  onChange={(patch) => onChange(user, patch)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
