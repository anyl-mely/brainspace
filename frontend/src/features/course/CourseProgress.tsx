import { cx } from '../../components/ui/styles'

export function CourseProgress({
  completed,
  total,
  value,
  label = 'Tiến độ học tập',
  unit = 'bài',
  className,
}: {
  completed: number
  total: number
  value: number
  label?: string
  unit?: string
  className?: string
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap justify-between gap-1 text-sm">
        <span>
          {completed}/{total} {unit} đã hoàn thành
        </span>
        <span className="font-semibold tabular-nums">{value}%</span>
      </div>
      <progress
        className={cx('h-2 w-full accent-indigo-600', className)}
        value={value}
        max={100}
        aria-label={label}
      />
    </div>
  )
}
