import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { buttonBase, buttonVariants, focusRing } from './styles'

export type ActionMenuItem = {
  id: string
  label: string
  onSelect: () => void
  tone?: 'default' | 'danger'
  disabledReason?: string | undefined
}

type OpenMenu = { style: CSSProperties; focusLast: boolean }

// Use a viewport-level portal so a scrollable table does not clip its menu.
export function ActionMenu({
  label,
  items,
  disabled = false,
  compact = false,
}: {
  label: string
  items: readonly ActionMenuItem[]
  disabled?: boolean
  compact?: boolean
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const [open, setOpen] = useState<OpenMenu | null>(null)
  const shown = open !== null && !disabled && items.length > 0

  function show(focusLast = false) {
    if (disabled || !items.length || !trigger.current) return
    const rect = trigger.current.getBoundingClientRect()
    const width = Math.max(1, Math.min(256, window.innerWidth - 16))
    const below = Math.max(0, window.innerHeight - rect.bottom - 12)
    const above = Math.max(0, rect.top - 12)
    const upward = below < items.length * 44 + 8 && above > below
    setOpen({
      focusLast,
      style: {
        position: 'fixed',
        width,
        left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        ...(upward ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
        maxHeight: Math.max(1, upward ? above : below),
      },
    })
  }

  useLayoutEffect(() => {
    if (!shown) return
    const buttons = menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    const item = open?.focusLast ? buttons?.[buttons.length - 1] : buttons?.[0]
    item?.focus({ preventScroll: true })
  }, [open, shown])

  useEffect(() => {
    if (!shown) return
    function outside(event: Event) {
      if (!(event.target instanceof Node)) return
      if (trigger.current?.contains(event.target) || menu.current?.contains(event.target)) return
      setOpen(null)
    }
    function viewportChanged(event: Event) {
      if (
        event.type === 'scroll' &&
        event.target instanceof Node &&
        menu.current?.contains(event.target)
      )
        return
      if (menu.current?.contains(document.activeElement))
        trigger.current?.focus({ preventScroll: true })
      setOpen(null)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('scroll', viewportChanged, true)
    window.addEventListener('resize', viewportChanged)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('scroll', viewportChanged, true)
      window.removeEventListener('resize', viewportChanged)
    }
  }, [shown])

  function closeAndFocus() {
    setOpen(null)
    trigger.current?.focus({ preventScroll: true })
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAndFocus()
      return
    }
    if (event.key === 'Tab') {
      // Return to the trigger before native Tab/Shift+Tab moves focus onward.
      closeAndFocus()
      return
    }
    const buttons = Array.from(
      menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    )
    if (!buttons.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const index = buttons.findIndex((button) => button === document.activeElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : event.key === 'ArrowDown'
            ? (index + 1) % buttons.length
            : index <= 0
              ? buttons.length - 1
              : index - 1
    buttons[next]?.focus()
  }

  return (
    <>
      <button
        ref={trigger}
        id={`${id}-trigger`}
        type="button"
        aria-label={label}
        title={compact ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        disabled={disabled || !items.length}
        className={`${buttonBase} ${buttonVariants.secondary} ${compact ? 'w-12 shrink-0' : 'w-32 shrink-0'} whitespace-nowrap`}
        onClick={() => {
          if (shown) closeAndFocus()
          else show()
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            show(event.key === 'ArrowUp')
          } else if (event.key === 'Escape' && shown) {
            event.preventDefault()
            closeAndFocus()
          }
        }}
      >
        {compact ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="size-5 shrink-0"
          >
            <circle cx="4" cy="10" r="1.5" />
            <circle cx="10" cy="10" r="1.5" />
            <circle cx="16" cy="10" r="1.5" />
          </svg>
        ) : (
          <>
            Thao tác{' '}
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="size-4 shrink-0"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 8 5 5 5-5" />
            </svg>
          </>
        )}
      </button>
      {shown &&
        open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            role="menu"
            aria-labelledby={`${id}-trigger`}
            onKeyDown={onMenuKey}
            style={open.style}
            className="z-50 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
          >
            {items.map((item) => (
              <button
                key={item.id}
                role="menuitem"
                aria-disabled={item.disabledReason ? true : undefined}
                type="button"
                tabIndex={-1}
                className={`block min-h-11 w-full rounded-md px-3 py-2 text-left text-sm font-medium ${focusRing} ${item.disabledReason ? 'cursor-not-allowed text-slate-500 focus:bg-slate-50' : item.tone === 'danger' ? 'text-red-700 hover:bg-red-50 focus:bg-red-50' : 'text-slate-800 hover:bg-slate-50 focus:bg-slate-50'}`}
                onClick={() => {
                  if (item.disabledReason) return
                  closeAndFocus()
                  item.onSelect()
                }}
              >
                {item.label}
                {item.disabledReason && (
                  <span className="mt-1 block text-xs font-normal text-slate-500">
                    {item.disabledReason}
                  </span>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
