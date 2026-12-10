import { useBlocker } from 'react-router'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'

export function CourseNavigationDialog({
  blocker,
  busy,
}: {
  blocker: ReturnType<typeof useBlocker>
  busy: boolean
}) {
  if (blocker.state !== 'blocked') return null
  return (
    <ConfirmationDialog
      title="Bỏ thay đổi chưa lưu?"
      danger
      busy={busy}
      onCancel={blocker.reset}
      onConfirm={blocker.proceed}
    >
      <p>
        {busy
          ? 'Đang lưu dữ liệu. Hãy chờ thao tác hoàn tất.'
          : 'Nếu tiếp tục, các thay đổi chưa lưu trên trang sẽ bị bỏ.'}
      </p>
    </ConfirmationDialog>
  )
}
