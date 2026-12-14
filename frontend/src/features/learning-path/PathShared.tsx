import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { Alert, Button, LoadingState } from '../../components/ui/primitives'
import { ConfirmationDialog } from '../../components/ui/ConfirmationDialog'
import { cx, focusRing, learningProgressClass } from '../../components/ui/styles'
import { ApiError } from '../../lib/api/api-error'
import { levelLabel, levelSchema } from '../course/course-data'
import { CourseProgress } from '../course/CourseProgress'
import { useAuth } from '../auth/auth.context'
import {
  detailSchema,
  statusLabel,
  statuses,
  type LearningPath,
  type PathWithItems,
} from './path-data'
import { usePathLinks, usePathMutation, usePathQuery, pathError } from './path-hooks'

export function Levels() {
  return levelSchema.options.map((level) => (
    <option key={level} value={level}>
      {levelLabel[level]}
    </option>
  ))
}
export function Statuses() {
  return statuses.options.map((value) => (
    <option key={value} value={value}>
      {statusLabel[value]}
    </option>
  ))
}
export function PathInfo({ path }: { path: LearningPath }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-slate-600">
      <span
        className={cx(
          'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold',
          path.status === 'COMPLETED'
            ? 'bg-green-50 text-green-800'
            : path.status === 'IN_PROGRESS'
              ? 'bg-indigo-50 text-indigo-800'
              : 'bg-slate-100 text-slate-700',
        )}
      >
        {statusLabel[path.status]}
      </span>
      <span>{levelLabel[path.level]}</span>
      <span>
        {path.targetDays} ngày · {path.minutesPerDay} phút/ngày
      </span>
    </div>
  )
}
export function PathProgress({ path }: { path: LearningPath }) {
  return (
    <CourseProgress
      completed={path.completed}
      total={path.total}
      unit="nhiệm vụ"
      className={learningProgressClass}
      value={Number(path.progress.toFixed(2))}
      label={'Tiến độ ' + path.title}
    />
  )
}
export function Retry({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <Alert tone="error">
      {error ? pathError(error) : 'Hãy kết nối lại mạng để tải dữ liệu.'}{' '}
      <Button variant="secondary" onClick={retry}>
        Thử lại
      </Button>
    </Alert>
  )
}
export function BackToPaths() {
  return (
    <Link
      to={usePathLinks().list}
      className={cx(
        'inline-flex min-h-11 items-center gap-2 rounded text-sm font-semibold text-indigo-700 hover:underline',
        focusRing,
      )}
    >
      <span aria-hidden="true">←</span> Danh sách lộ trình
    </Link>
  )
}

export function ReadPath({ children }: { children: (path: PathWithItems) => ReactNode }) {
  const { pathId } = useParams()
  const { user } = useAuth()
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <BackToPaths />
      {pathId && z.uuid().safeParse(pathId).success ? (
        <PathResource key={JSON.stringify([user?.id, user?.role, pathId])} id={pathId}>
          {children}
        </PathResource>
      ) : (
        <Alert tone="error">Đường dẫn lộ trình không hợp lệ.</Alert>
      )}
    </div>
  )
}
function PathResource({
  id,
  children,
}: {
  id: string
  children: (path: PathWithItems) => ReactNode
}) {
  const query = usePathQuery('/learning-paths/' + id, detailSchema)
  const failed = query.isError || query.isPaused
  const denied =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0)
  return (
    <>
      {failed && <Retry error={query.error} retry={() => void query.refetch()} />}
      {query.data && query.isFetchedAfterMount && !denied
        ? children(query.data)
        : !failed && <LoadingState label="Đang tải lộ trình…" />}
    </>
  )
}
export function DeletePath({
  path,
  goBack = false,
  disabled = false,
}: {
  path: LearningPath
  goBack?: boolean
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const mutation = usePathMutation()
  const navigate = useNavigate()
  const { list } = usePathLinks()
  return (
    <>
      <Button
        variant="ghost"
        className="text-red-700 enabled:hover:bg-red-50"
        disabled={disabled}
        aria-label={'Xóa lộ trình ' + path.title}
        onClick={() => {
          mutation.reset()
          setOpen(true)
        }}
      >
        Xóa
      </Button>
      {open && (
        <ConfirmationDialog
          title="Xóa lộ trình?"
          danger
          busy={mutation.isPending}
          confirmLabel="Xóa lộ trình"
          error={mutation.error ? pathError(mutation.error) : undefined}
          onCancel={() => setOpen(false)}
          onConfirm={() =>
            mutation.mutate(
              { method: 'DELETE', path: '/learning-paths/' + path.id },
              {
                onSuccess: () => {
                  setOpen(false)
                  if (goBack) void navigate(list, { replace: true })
                },
              },
            )
          }
        >
          Bạn sẽ xóa “{path.title}” và toàn bộ nhiệm vụ. Các chủ đề vẫn được giữ lại.
        </ConfirmationDialog>
      )}
    </>
  )
}
