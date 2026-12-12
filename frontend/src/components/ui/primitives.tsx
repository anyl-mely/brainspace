import type { ComponentPropsWithoutRef, ComponentPropsWithRef, ReactNode } from 'react'
import { roleLabel, statusLabel } from '../../locales/vi-labels'
import { buttonBase, buttonVariants, cx, fieldClass, panelClass } from './styles'

type ButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: keyof typeof buttonVariants
  busy?: boolean
  fullWidth?: boolean
}

// Default to a non-submit button; forms explicitly opt into type="submit".
export function Button({
  variant = 'primary',
  busy = false,
  fullWidth = false,
  type = 'button',
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(buttonBase, buttonVariants[variant], fullWidth && 'w-full', className)}
    >
      {busy && (
        <span
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none"
        />
      )}
      {children}
    </button>
  )
}

export function TextInput({ className, ...props }: ComponentPropsWithRef<'input'>) {
  return <input {...props} className={cx(fieldClass, className)} />
}

export function SelectInput({ className, ...props }: ComponentPropsWithoutRef<'select'>) {
  return <select {...props} className={cx(fieldClass, className)} />
}

export function TextArea({ className, ...props }: ComponentPropsWithoutRef<'textarea'>) {
  return <textarea {...props} className={cx(fieldClass, 'resize-y', className)} />
}

export function Panel({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div {...props} className={cx(panelClass, className)} />
}

export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="space-y-1">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
      {description && <p className="text-sm leading-relaxed text-slate-600">{description}</p>}
    </header>
  )
}

const alertStyles = {
  error: 'border-red-200 bg-red-50 text-red-800',
  success: 'border-green-200 bg-green-50 text-green-800',
  info: 'border-indigo-200 bg-indigo-50 text-indigo-900',
} as const

export function Alert({
  tone = 'info',
  children,
}: {
  tone?: keyof typeof alertStyles
  children: ReactNode
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'break-words rounded-lg border px-3 py-3 text-sm leading-relaxed',
        alertStyles[tone],
      )}
    >
      {children}
    </div>
  )
}

export function LoadingState({ label = 'Đang tải…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-4 text-sm text-slate-600">
      <span
        aria-hidden="true"
        className="size-5 shrink-0 animate-spin rounded-full border-2 border-indigo-600 border-r-transparent motion-reduce:animate-none"
      />
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-slate-300 px-5 py-8 text-center">
      <p className="font-semibold text-slate-900">{title}</p>
      {description && <p className="text-sm text-slate-600">{description}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  )
}

export function RoleBadge({ role }: { role: Parameters<typeof roleLabel>[0] }) {
  return (
    <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
      {roleLabel(role)}
    </span>
  )
}

export function StatusBadge({ status }: { status: Parameters<typeof statusLabel>[0] }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        status === 'ACTIVE' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-900',
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {statusLabel(status)}
    </span>
  )
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const initials =
    words.length > 1
      ? `${Array.from(words[0] ?? '')[0] ?? ''}${Array.from(words.at(-1) ?? '')[0] ?? ''}`
      : Array.from(words[0] ?? '')
          .slice(0, 2)
          .join('')
  // Decorative: the adjacent text supplies the accessible name. No third-party image requests.
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-indigo-100 font-semibold text-indigo-800',
        size === 'lg' ? 'size-24 text-2xl' : 'size-10 text-sm',
      )}
    >
      {initials.toLocaleUpperCase('vi-VN') || '?'}
    </span>
  )
}

export function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <Panel>
      <p className="text-sm text-slate-600">{label}</p>
      <p className="text-3xl font-bold tabular-nums text-slate-900">
        {new Intl.NumberFormat('vi-VN').format(value)}
      </p>
    </Panel>
  )
}
