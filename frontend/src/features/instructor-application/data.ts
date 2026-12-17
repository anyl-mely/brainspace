import { z } from 'zod'
import { roleSchema, statusSchema } from '../auth/account.api'
import { ApiError } from '../../lib/api/api-error'
import { receiptUuid } from '../../lib/receipt'

export const base = '/instructor-applications'
export const home = '/app/instructor-application'
export const queue = '/admin' + base
export const labels = {
  DRAFT: 'Bản nháp',
  PENDING: 'Đang chờ xét duyệt',
  APPROVED: 'Đã được phê duyệt',
  REJECTED: 'Đã từ chối',
  WITHDRAWN: 'Đã rút',
}
export const types = { CERTIFICATE: 'Chứng chỉ', DEGREE: 'Bằng cấp', OTHER: 'Minh chứng khác' }
const state = z.enum(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'])
const date = z.iso.datetime().nullable()
const summary = z.object({
  id: z.uuid(),
  status: state,
  version: z.int().positive(),
  applicantName: z.string(),
  expertise: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  submittedAt: date,
  reviewedAt: date,
  withdrawnAt: date,
  applicant: z.object({ role: roleSchema, status: statusSchema }).optional(),
})
export const list = z.object({
  items: z.array(summary),
  pagination: z.object({ page: z.int(), limit: z.int(), total: z.int() }),
})
export const fileDto = z.strictObject({
  id: z.uuid(),
  state: z.enum(['READY', 'PROCESSING']),
  mimeType: z.enum(['image/png', 'image/jpeg', 'application/pdf']),
  sizeBytes: z.int().positive().max(5242880),
  createdAt: z.iso.datetime(),
  evidenceType: z.enum(['CERTIFICATE', 'DEGREE', 'OTHER']),
})
export const foundFile = z.union([
  fileDto,
  z.strictObject({ id: z.uuid(), state: z.literal('REMOVED') }),
])
export const detail = summary.extend({
  education: z.string(),
  motivation: z.string(),
  institution: z.string(),
  experience: z.string(),
  reviewReason: z.string().nullable(),
  consentAt: date,
  evidenceExpired: z.boolean(),
  evidence: z.array(fileDto),
  reviewerId: z.uuid().nullable().optional(),
})
export type Application = z.output<typeof detail>
export type Item = z.output<typeof fileDto>
export type Person = { id: string; role: 'STUDENT' | 'INSTRUCTOR' | 'ADMIN' }
export const fields = [
  ['applicantName', 'Tên ứng viên', 100, true, 'Họ tên dùng trên hồ sơ'],
  [
    'education',
    'Học vấn và chuyên ngành',
    500,
    true,
    'Bằng cấp, chuyên ngành hoặc quá trình tự học',
  ],
  ['institution', 'Trường hoặc đơn vị', 200, false, 'Tên trường hoặc tổ chức đào tạo'],
  ['expertise', 'Lĩnh vực giảng dạy', 300, true, 'Ví dụ, lập trình web và thiết kế giao diện'],
  ['experience', 'Kinh nghiệm', 2000, false, 'Các dự án hoặc lớp học bạn từng phụ trách'],
  [
    'motivation',
    'Định hướng giảng dạy',
    2000,
    true,
    'Bạn muốn dạy gì và giúp người học đạt mục tiêu nào?',
  ],
] as const
export type FormDataFields = Record<(typeof fields)[number][0], string>
export const plain = (s: string) => !/[^\P{Cc}\t\r\n]|[\p{Cf}\p{Cs}]/u.test(s)
export const formatDate = (utc: string) =>
  new Date(utc).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
export function errorText(e: unknown) {
  if (!(e instanceof ApiError)) return 'Kết nối bị gián đoạn. Vui lòng kiểm tra lại kết quả.'
  const messages: Record<number, string> = {
    400: 'Dữ liệu chưa hợp lệ. Hãy kiểm tra thông tin và tệp minh chứng.',
    401: 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.',
    403: 'Bạn không có quyền thực hiện thao tác này.',
    404: 'Không tìm thấy hồ sơ hoặc minh chứng.',
    409: 'Hồ sơ đã thay đổi hoặc đang được xử lý. Kiểm tra lại trước khi tiếp tục.',
    413: 'Tệp quá lớn. Vui lòng chọn tệp tối đa 5 MiB.',
    415: 'Chỉ hỗ trợ tệp PDF, JPEG và PNG hợp lệ.',
    429: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.',
    503: 'Kho minh chứng đang gián đoạn. Hãy kiểm tra lại sau.',
  }
  const message =
    e.code === 'APPLICATION_LIMIT'
      ? 'Bạn đã tạo 3 hồ sơ trong 24 giờ qua. Hãy thử lại sau.'
      : e.code === 'EVIDENCE_LIMIT'
        ? 'Đã đạt giới hạn lưu trữ. Gỡ tệp nháp hoặc chờ minh chứng cũ hết hạn.'
        : (messages[e.status ?? 0] ?? 'Chưa nhận được kết quả. Vui lòng kiểm tra lại.')
  return (
    message +
    (e.requestId && z.uuid().safeParse(e.requestId).success ? ' Mã yêu cầu ' + e.requestId : '')
  )
}
export const predicted = (owner: string, key: string, application?: string) =>
  receiptUuid(
    application
      ? ['instructor-evidence/v1', owner, application, key]
      : ['instructor-application/v1', owner, key],
  )

export function initial(name: string, data?: Application): FormDataFields {
  return {
    applicantName: data?.applicantName ?? name,
    education: data?.education ?? '',
    expertise: data?.expertise ?? '',
    institution: data?.institution ?? '',
    experience: data?.experience ?? '',
    motivation: data?.motivation ?? '',
  }
}
export function valid(values: FormDataFields) {
  return fields.every(
    ([key, , max, required]) =>
      (!required || values[key].trim()) && values[key].length <= max && plain(values[key]),
  )
}
