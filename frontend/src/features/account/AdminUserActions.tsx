import { ActionMenu, type ActionMenuItem } from '../../components/ui/ActionMenu'
import { canManageUser, type AdminPatch, type AdminUser } from './admin-data'

export function AdminUserActions({
  user,
  currentUserId,
  busy = false,
  onDetails,
  onChange,
}: {
  user: AdminUser
  currentUserId: string | undefined
  busy?: boolean
  onDetails: () => void
  onChange: (patch: AdminPatch) => void
}) {
  const manageable = canManageUser(currentUserId, user)
  if (currentUserId === user.id)
    return (
      <span
        className="inline-block text-slate-400"
        title="Không có thao tác quản trị cho tài khoản của bạn."
      >
        <span aria-hidden="true">—</span>
        <span className="sr-only">Không có thao tác quản trị cho tài khoản của bạn.</span>
      </span>
    )
  const items: ActionMenuItem[] = [{ id: 'details', label: 'Xem chi tiết', onSelect: onDetails }]
  if (manageable) {
    items.push(
      {
        id: 'role',
        label: user.role === 'STUDENT' ? 'Cấp quyền giảng viên' : 'Chuyển về học viên',
        onSelect: () => onChange({ role: user.role === 'STUDENT' ? 'INSTRUCTOR' : 'STUDENT' }),
      },
      {
        id: 'status',
        label: user.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
        tone: user.status === 'ACTIVE' ? 'danger' : 'default',
        onSelect: () => onChange({ status: user.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE' }),
      },
    )
  }
  return (
    <div className="inline-flex justify-center">
      <ActionMenu
        label={`Thao tác: ${user.displayName} (${user.email})`}
        items={items}
        disabled={busy}
      />
    </div>
  )
}
