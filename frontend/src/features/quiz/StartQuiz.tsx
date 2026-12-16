import { Alert, Button } from '../../components/ui/primitives'
import { attemptError, denied } from './attempt-data'
import type { Summary } from './quiz-data'
import type { useStart } from './use-start'

type Start = ReturnType<typeof useStart>
export function StartButton({ start, id }: { start: Start; id: string }) {
  return (
    <Button
      disabled={start.busy || !!start.values[id] || denied(start.error)}
      busy={start.busy && start.current === id}
      onClick={() => start.send(id)}
    >
      {start.busy && start.current === id
        ? 'Đang mở bài…'
        : start.values[id]
          ? 'Chờ xác nhận'
          : 'Bắt đầu làm bài'}
    </Button>
  )
}
export function StartNotice({ start, items }: { start: Start; items: Summary[] }) {
  return (
    <>
      {start.limited && (
        <Alert>
          Trình duyệt chặn lưu mã lượt làm bài. Hãy giữ tab này mở cho đến khi xác nhận được kết
          quả.
        </Alert>
      )}
      {!!start.error && (
        <Alert tone="error">
          {attemptError(start.error)}{' '}
          {denied(start.error) && (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Xác thực lại
            </Button>
          )}
        </Alert>
      )}
      {Object.keys(start.values).map((id) => {
        const name = items.find((q) => q.id === id)?.title
        // Inserting a notice above the list can move a link under a mobile double tap.
        if (start.busy && id === start.current && !start.recovering) return null
        return (
          <Alert key={id}>
            <p>
              Chưa xác nhận được lượt làm bài{name ? ' “' + name + '”' : ''}. Kiểm tra kết quả hoặc
              gửi lại cùng mã để tránh tạo trùng.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={start.busy || denied(start.error)}
                onClick={() => start.send(id, true)}
              >
                Kiểm tra lượt làm bài
              </Button>
              <Button
                variant="secondary"
                disabled={start.busy || denied(start.error)}
                onClick={() => start.send(id)}
              >
                Gửi lại yêu cầu
              </Button>
            </div>
          </Alert>
        )
      })}
    </>
  )
}
