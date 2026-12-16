import { Link } from 'react-router'
import { Alert, Button, TextArea, TextInput } from '../../components/ui/primitives'
import { cx, focusRing } from '../../components/ui/styles'
import { TopicPicker } from '../learning-path/ItemEditor'
import { cardInput, message, root, title, type Editable, type useCreate } from './flashcard-data'

export function Back() {
  return (
    <Link
      to={root}
      className={cx(
        'inline-flex min-h-11 items-center text-sm font-semibold text-indigo-700 hover:underline',
        focusRing,
      )}
    >
      ← Thẻ ghi nhớ
    </Link>
  )
}
export function Retry({ error, reload }: { error: unknown; reload: () => void }) {
  return (
    <Alert tone="error">
      {message(error)}{' '}
      <Button variant="secondary" onClick={reload}>
        Tải lại
      </Button>
    </Alert>
  )
}
export function Receipt({ action }: { action: ReturnType<typeof useCreate> }) {
  if (action.uncertain || action.absent)
    return (
      <Alert tone={action.absent ? 'info' : 'error'}>
        {action.error && <p>{message(action.error)}</p>}
        {action.absent
          ? 'Chưa tìm thấy bản ghi. Lần lưu trước có thể vẫn đang xử lý. Bạn có thể kiểm tra lại hoặc lưu lại với cùng mã yêu cầu.'
          : 'Chưa xác định thao tác đã lưu hay chưa. Hãy kiểm tra trước khi gửi lại.'}{' '}
        <Button variant="secondary" busy={action.busy} onClick={() => action.submit(null)}>
          Kiểm tra kết quả
        </Button>
      </Alert>
    )
  if (action.error) return <Alert tone="error">{message(action.error)}</Alert>
  return null
}

export function TitleField({
  value,
  set,
  invalid,
}: {
  value: string
  set: (text: string) => void
  invalid: boolean
}) {
  const bad = invalid && !title.safeParse(value).success
  return (
    <label className="block text-sm font-semibold">
      Tên bộ thẻ
      <TextInput
        required
        maxLength={150}
        autoComplete="off"
        placeholder="Ví dụ: Nền tảng React"
        aria-invalid={bad}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {bad && <span className="text-red-700">Nhập tên từ 1 đến 150 ký tự.</span>}
    </label>
  )
}
export function CardFields({
  value,
  change,
  invalid,
}: {
  value: Editable
  change: (v: Editable) => void
  invalid: boolean
}) {
  const bad = (key: 'front' | 'back' | 'topicLabel') =>
    invalid && !cardInput.shape[key].safeParse(value[key]).success
  return (
    <div className="grid min-w-0 gap-4 text-sm font-medium">
      <div className="grid gap-4 md:grid-cols-2">
        {(['front', 'back'] as const).map((key) => (
          <div key={key} className="min-w-0">
            <label htmlFor={'flashcard-' + key}>{key === 'front' ? 'Mặt trước' : 'Mặt sau'}</label>
            <TextArea
              id={'flashcard-' + key}
              required
              rows={4}
              placeholder={
                key === 'front' ? 'Nhập câu hỏi hoặc thuật ngữ' : 'Nhập đáp án hoặc định nghĩa'
              }
              autoComplete="off"
              aria-invalid={bad(key)}
              maxLength={key === 'front' ? 500 : 2000}
              value={value[key]}
              onChange={(e) => change({ ...value, [key]: e.target.value })}
            />
            {bad(key) && (
              <span className="text-red-700">
                Nhập nội dung hợp lệ, tối đa {key === 'front' ? 500 : 2000} ký tự.
              </span>
            )}
          </div>
        ))}
      </div>
      <TopicPicker
        subject="thẻ"
        value={value.topicLabel}
        choose={(topicLabel, t) => change({ ...value, topicLabel, topicId: t?.id })}
      />
      {bad('topicLabel') && (
        <p className="text-red-700">Chọn hoặc nhập chủ đề từ 1 đến 150 ký tự.</p>
      )}
    </div>
  )
}
export function Source({ doc }: { doc: { id: string; title: string } | null }) {
  return doc ? (
    <Link
      className={cx('text-sm text-indigo-700 underline underline-offset-2', focusRing)}
      to={'/app/library/' + doc.id}
    >
      {doc.title}
    </Link>
  ) : (
    <span className="text-sm text-slate-500">Không có nguồn liên kết</span>
  )
}
