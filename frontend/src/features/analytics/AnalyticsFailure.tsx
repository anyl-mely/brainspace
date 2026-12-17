import { Alert, Button } from '../../components/ui/primitives'
import { ApiError } from '../../lib/api/api-error'

export function AnalyticsFailure({ error, reload }: { error: unknown; reload: () => void }) {
  const status = error instanceof ApiError ? error.status : null
  const message =
    status === 401
      ? 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'
      : status === 403
        ? 'Bạn không có quyền xem dữ liệu này.'
        : status === 409 || (error instanceof ApiError && error.code === 'INVALID_RESPONSE')
          ? 'Dữ liệu học tập chưa nhất quán. Vui lòng thử lại hoặc liên hệ hỗ trợ.'
          : status === 429
            ? 'Quá nhiều yêu cầu. Vui lòng đợi rồi thử lại.'
            : 'Chưa thể tải dữ liệu học tập. Hãy kiểm tra kết nối.'
  return (
    <Alert tone="error">
      {message}{' '}
      {status === 401 ? (
        <Button variant="secondary" onClick={() => window.location.reload()}>
          Xác thực lại
        </Button>
      ) : (
        status !== 403 && (
          <Button variant="secondary" onClick={reload}>
            Thử lại
          </Button>
        )
      )}
    </Alert>
  )
}
