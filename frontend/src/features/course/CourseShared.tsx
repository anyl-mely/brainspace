import { useState, type ReactNode, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useCourseDraft } from './course-draft'
import {
  Alert,
  Button,
  EmptyState,
  LoadingState,
  Panel,
  SelectInput,
  TextArea,
  TextInput,
} from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { courseError, type useConfirmedCommand } from './course-hooks'
import {
  courseStatusLabel,
  levelLabel,
  levelSchema,
  courseStatusSchema,
  metadataInputSchema,
  type MetadataInput,
  type Course,
  type ManagedCourse,
} from './course-data'
export function CourseStatus({ status }: { status: Course['status'] }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${status === 'PUBLISHED' ? 'bg-green-50 text-green-800' : status === 'REJECTED' ? 'bg-red-50 text-red-800' : status === 'PENDING' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}
    >
      {courseStatusLabel[status]}
    </span>
  )
}
export function CourseLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      className="inline-flex items-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
      to={to}
    >
      {children}
    </Link>
  )
}
export function QueryState({
  pending,
  error,
  retry,
}: {
  pending: boolean
  error: unknown
  retry: () => void
}) {
  return (
    <>
      {pending && <LoadingState />}
      {!!error && (
        <Alert tone="error">
          {courseError(error)}{' '}
          <Button variant="secondary" onClick={retry}>
            Thử lại
          </Button>
        </Alert>
      )}
    </>
  )
}
export function Pages({
  data,
  setPage,
  busy,
}: {
  data: { page: number; limit: number; total: number }
  setPage: (page: number) => void
  busy?: boolean
}) {
  const last = Math.max(1, Math.ceil(data.total / data.limit))
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>
        {data.total} kết quả · Trang {data.page}/{last}
      </p>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={busy || data.page <= 1}
          onClick={() => setPage(data.page - 1)}
        >
          Trước
        </Button>
        <Button
          variant="secondary"
          disabled={busy || data.page >= last}
          onClick={() => setPage(data.page + 1)}
        >
          Sau
        </Button>
      </div>
    </div>
  )
}
export function CourseFilters({
  onApply,
  statuses = false,
  defaultStatus = '',
}: {
  onApply: (value: Record<string, string>) => void
  statuses?: boolean
  defaultStatus?: string
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [level, setLevel] = useState('')
  const [status, setStatus] = useState(defaultStatus)
  function apply(event: FormEvent) {
    event.preventDefault()
    onApply({ search, category, level, ...(statuses ? { status } : {}) })
  }
  return (
    <Panel>
      <form className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={apply}>
        <label className="text-sm font-medium">
          Tìm kiếm
          <TextInput
            value={search}
            maxLength={150}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tên khóa học"
          />
        </label>
        <label className="text-sm font-medium">
          Danh mục
          <TextInput
            value={category}
            maxLength={80}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Tên danh mục chính xác"
          />
        </label>
        <label className="text-sm font-medium">
          Trình độ
          <SelectInput value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">Tất cả</option>
            {levelSchema.options.map((v) => (
              <option key={v} value={v}>
                {levelLabel[v]}
              </option>
            ))}
          </SelectInput>
        </label>
        {statuses && (
          <label className="text-sm font-medium">
            Trạng thái
            <SelectInput value={status} onChange={(e) => setStatus(e.target.value)}>
              {!defaultStatus && <option value="">Tất cả</option>}
              {courseStatusSchema.options.map((v) => (
                <option key={v} value={v}>
                  {courseStatusLabel[v]}
                </option>
              ))}
            </SelectInput>
          </label>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-4">
          <Button type="submit">Áp dụng</Button>
          <Button
            variant="secondary"
            onClick={() => {
              setSearch('')
              setCategory('')
              setLevel('')
              setStatus(defaultStatus)
              onApply(defaultStatus ? { status: defaultStatus } : {})
            }}
          >
            Xóa lọc
          </Button>
        </div>
      </form>
    </Panel>
  )
}
export function MetadataForm({
  initial,
  busy,
  onSave,
  onDirtyChange,
}: {
  initial?: Course
  busy: boolean
  onSave: (data: MetadataInput, markSaved: () => void) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const draft = useCourseDraft<MetadataInput>(
    {
      title: initial?.title ?? '',
      category: initial?.category ?? '',
      description: initial?.description ?? '',
      level: initial?.level ?? 'BEGINNER',
    },
    onDirtyChange,
  )
  const { title, category, description, level } = draft.values
  const [invalid, setInvalid] = useState(false)
  return (
    <Panel>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const result = metadataInputSchema.safeParse({ title, category, description, level })
          setInvalid(!result.success)
          if (!busy && result.success) onSave(result.data, () => draft.markSaved(result.data))
        }}
      >
        <label className="block text-sm font-medium">
          Tên khóa học
          <TextInput
            required
            maxLength={150}
            value={title}
            disabled={busy}
            onChange={(e) => draft.update('title', e.target.value)}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Danh mục
            <TextInput
              required
              maxLength={80}
              value={category}
              disabled={busy}
              onChange={(e) => draft.update('category', e.target.value)}
            />
          </label>
          <label className="text-sm font-medium">
            Trình độ
            <SelectInput
              value={level}
              disabled={busy}
              onChange={(e) => draft.update('level', levelSchema.parse(e.target.value))}
            >
              {levelSchema.options.map((v) => (
                <option key={v} value={v}>
                  {levelLabel[v]}
                </option>
              ))}
            </SelectInput>
          </label>
        </div>
        <label className="block text-sm font-medium">
          Mô tả
          <TextArea
            rows={5}
            maxLength={10000}
            value={description}
            disabled={busy}
            onChange={(e) => draft.update('description', e.target.value)}
          />
        </label>
        {draft.dirty && <p className="text-xs font-medium text-amber-700">Có thay đổi chưa lưu</p>}
        {invalid && <Alert tone="error">Tên, danh mục hoặc mô tả không hợp lệ.</Alert>}
        <Button busy={busy} type="submit">
          Lưu khóa học
        </Button>
      </form>
    </Panel>
  )
}
export function CommandDialog({
  controller,
}: {
  controller: ReturnType<typeof useConfirmedCommand>
}) {
  const { pending, mutation, close } = controller
  if (!pending) return null
  return (
    <ConfirmationDialog
      title={pending.title}
      danger={pending.danger ?? false}
      busy={mutation.isPending}
      error={mutation.error ? courseError(mutation.error) : ''}
      onCancel={close}
      onConfirm={() => {
        if (!mutation.isPending && !mutation.error)
          mutation.mutate(pending.command, { onSuccess: close })
      }}
    >
      <p>{pending.message}</p>
    </ConfirmationDialog>
  )
}
export function CourseTable({
  items,
  actions,
}: {
  items: ManagedCourse[]
  actions: (item: ManagedCourse) => ReactNode
}) {
  if (!items.length)
    return (
      <EmptyState
        title="Chưa có khóa học phù hợp."
        description="Thử thay đổi bộ lọc hoặc tạo khóa học mới nếu có quyền."
      />
    )
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[650px] text-sm">
        <caption className="sr-only">Danh sách khóa học</caption>
        <thead className="bg-slate-50">
          <tr>
            {['Khóa học', 'Trình độ', 'Trạng thái', 'Người học', 'Thao tác'].map((label, i) => (
              <th
                key={label}
                scope="col"
                className={`p-3 ${i === 0 ? 'text-left' : 'text-center'}`}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id} className="border-b border-slate-100 align-middle">
              <td className="p-3 text-left">
                <p className="font-semibold break-words">{row.title}</p>
                <p className="text-xs text-slate-500">
                  {row.category} · {row.instructor.displayName}
                </p>
              </td>
              <td className="p-3 text-center">{levelLabel[row.level]}</td>
              <td className="p-3 text-center">
                <CourseStatus status={row.status} />
              </td>
              <td className="p-3 text-center tabular-nums">{row.enrollmentCount}</td>
              <td className="p-3 text-center">{actions(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
