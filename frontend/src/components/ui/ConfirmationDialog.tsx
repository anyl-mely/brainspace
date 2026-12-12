import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { Alert, Button } from './primitives'

const confirmVariants = { primary: 'primary', warning: 'warning', destructive: 'danger' } as const

export function ConfirmationDialog({
  title,
  children,
  confirmLabel = 'Xác nhận',
  danger = false,
  tone = danger ? 'destructive' : 'primary',
  confirmDisabled = false,
  fallbackFocus,
  busy = false,
  error,
  onCancel,
  onConfirm,
}: {
  title: string
  children: ReactNode
  confirmLabel?: string
  danger?: boolean
  tone?: keyof typeof confirmVariants
  confirmDisabled?: boolean
  fallbackFocus?: RefObject<HTMLElement | null>
  busy?: boolean
  error?: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement
    const fallback = fallbackFocus?.current
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLButtonElement>('[data-cancel]')?.focus()
    return () => {
      if (dialog.open) dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected && previous !== document.body) {
        previous.focus()
        if (document.activeElement === previous) return
      }
      fallback?.focus()
    }
  }, [fallbackFocus])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
      className="m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/50"
    >
      <div className="space-y-4">
        <h2 id={titleId} className="text-xl font-semibold">
          {title}
        </h2>
        <div id={descriptionId} className="space-y-2 break-words text-sm text-slate-600">
          {children}
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button data-cancel variant="secondary" disabled={busy} onClick={onCancel}>
            Hủy
          </Button>
          <Button
            variant={confirmVariants[tone]}
            busy={busy}
            disabled={confirmDisabled || !!error}
            onClick={onConfirm}
          >
            {busy ? 'Đang xử lý…' : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  )
}
