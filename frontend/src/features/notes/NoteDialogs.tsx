import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { Alert, Button } from '../../components/ui/primitives'
import { noteError, type Summary, type useNoteChange } from './notes-data'

export function NoteRetry({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="space-y-2">
      <Alert tone="error">{noteError(error)}</Alert>
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </div>
  )
}

export function DeleteNote({
  item,
  change,
  close,
  removed,
}: {
  item: Summary
  change: ReturnType<typeof useNoteChange>
  close: () => void
  removed: () => void
}) {
  return (
    <ConfirmationDialog
      title="Xóa ghi chú?"
      confirmLabel="Xóa ghi chú"
      danger
      busy={change.isPending}
      onCancel={() => {
        change.reset()
        close()
      }}
      onConfirm={() => change.mutate({ method: 'DELETE', id: item.id }, { onSuccess: removed })}
    >
      <p>
        Ghi chú <strong className="[overflow-wrap:anywhere]">{item.title}</strong> sẽ bị xóa vĩnh
        viễn. Tài liệu liên kết vẫn được giữ lại.
      </p>
      {change.isError && <Alert tone="error">{noteError(change.error)}</Alert>}
    </ConfirmationDialog>
  )
}
