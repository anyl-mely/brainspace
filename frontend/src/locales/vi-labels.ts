// Presentation labels only; API/DB enums remain unchanged.
const roles = { STUDENT: 'Học viên', INSTRUCTOR: 'Giảng viên', ADMIN: 'Quản trị viên' }
const statuses = { ACTIVE: 'Đang hoạt động', LOCKED: 'Đã khóa' }
const metrics: Record<string, string> = {
  users: 'Tổng tài khoản',
  activeUsers: 'Tài khoản hoạt động',
  instructors: 'Giảng viên',
  courses: 'Khóa học',
  documents: 'Tài liệu',
  aiRequests: 'Lượt yêu cầu AI',
  aiTokens: 'Token AI',
}
export const roleLabel = (role: keyof typeof roles) => roles[role]
export const statusLabel = (status: keyof typeof statuses) => statuses[status]
export const metricLabel = (key: string) => metrics[key] ?? 'Chỉ số khác'
const errors: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.',
  INVALID_CURRENT_PASSWORD: 'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.',
  INVALID_AVATAR: 'Ảnh không hợp lệ hoặc quá lớn về kích thước điểm ảnh. Vui lòng chọn ảnh khác.',
  PAYLOAD_TOO_LARGE: 'Tệp vượt quá dung lượng cho phép.',
  UNSUPPORTED_MEDIA_TYPE: 'Định dạng hoặc kiểu dữ liệu không được hỗ trợ.',
  STORAGE_UNAVAILABLE: 'Chưa thể lưu hoặc đọc ảnh. Vui lòng thử lại sau.',

  NETWORK_ERROR: 'Không thể kết nối với hệ thống. Vui lòng kiểm tra kết nối và thử lại.',
  INVALID_OTP: 'Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng thử lại hoặc yêu cầu mã mới.',
  INVALID_EMAIL_TOKEN: 'Phiên xác thực không hợp lệ hoặc đã hết hạn. Vui lòng bắt đầu lại.',
  EMAIL_NOT_VERIFIED: 'Email chưa được xác thực. Vui lòng hoàn tất xác thực.',
  UNAUTHENTICATED: 'Thông tin xác thực không hợp lệ hoặc phiên đã hết hạn. Vui lòng đăng nhập lại.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  RATE_LIMITED: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.',
  VALIDATION_ERROR: 'Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.',
  CONFLICT: 'Không thể thực hiện vì dữ liệu bị trùng hoặc xung đột.',
  INVALID_STATE: 'Trạng thái hiện tại không cho phép thao tác này.',
  NOT_FOUND: 'Không tìm thấy thông tin được yêu cầu.',
}
export function apiErrorText(code: string, status: number | null) {
  const translated = Object.hasOwn(errors, code) ? errors[code] : undefined
  if (translated) return translated
  if (status === 429) return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.'
  if (status === 400) return 'Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.'
  if (status !== null && status >= 500 && status <= 599)
    return 'Hệ thống đang gặp sự cố. Vui lòng thử lại sau.'
  return 'Không thể hoàn tất yêu cầu. Vui lòng thử lại.'
}
