import { AccountIdentity } from '../../features/account/AccountIdentity'
import { iconPaths, type LayoutIconName } from './layout-policy'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { LogoutButton } from '../../features/account/AccountPages'
import type { UserRole } from '../../features/auth/auth.types'
import { roleLabel } from '../../locales/vi-labels'
import { Button } from '../ui/primitives'
import { cx, focusRing } from '../ui/styles'

export function LayoutIcon({ name, className }: { name: LayoutIconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cx('shrink-0', className ?? 'size-5')}
    >
      <path d={iconPaths[name]} />
    </svg>
  )
}

export function BrandLink({ to = '/' }: { to?: string }) {
  return (
    <Link
      to={to}
      aria-label="BrainSpace"
      className={cx('inline-flex shrink-0 items-center gap-2.5 rounded-lg', focusRing)}
    >
      <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
        <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 32 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          className="size-7"
        >
          <path d="M16 6v20M16 9C9 3 5 11 8 15c-5 4-1 11 5 8l3 3M16 9c7-6 11 2 8 6 5 4 1 11-5 8l-3 3M8 15l4 2M24 15l-4 2" />
        </svg>
      </span>
      <span className="text-lg font-bold tracking-tight text-slate-900">
        Brain<span className="text-indigo-600">Space</span>
      </span>
    </Link>
  )
}

export function SkipLink() {
  return (
    <a
      href="#main-content"
      className={cx(
        'sr-only z-50 rounded-lg bg-white px-4 py-3 font-semibold text-indigo-700 focus:not-sr-only focus:fixed focus:top-2 focus:left-2',
        focusRing,
      )}
    >
      Chuyển đến nội dung chính
    </a>
  )
}

type NavigationProps = {
  label: string
  children: ReactNode
  className?: string
  navClassName?: string
  variant?: 'public' | 'workspace'
}

// One navigation tree. On small screens it expands in normal document flow;
// it is intentionally a disclosure, not a modal or a focus trap.
function NavigationDisclosure({
  label,
  children,
  className,
  navClassName,
  variant = 'workspace',
}: NavigationProps) {
  const [open, setOpen] = useState(false)
  const navigationId = useId()
  // Button is the existing primitive. Its DOM ref is not required: the wrapper
  // finds the native toggle only when restoring focus after Escape.
  const wrapperRef = useRef<HTMLDivElement>(null)

  function closeAndFocus() {
    setOpen(false)
    const toggle = wrapperRef.current?.querySelector<HTMLButtonElement>('button[data-nav-toggle]')
    toggle?.focus()
  }

  return (
    <div
      ref={wrapperRef}
      className={cx('min-w-0', className)}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault()
          closeAndFocus()
        }
      }}
    >
      <Button
        type="button"
        variant="secondary"
        data-nav-toggle="true"
        aria-expanded={open}
        aria-controls={navigationId}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        className={cx('w-full lg:hidden', variant === 'public' && 'sm:w-auto')}
      >
        <span className="flex items-center gap-2">
          <LayoutIcon name={open ? 'close' : 'menu'} />
          {open ? 'Đóng điều hướng' : 'Điều hướng'}
        </span>
        <LayoutIcon name="chevron" className={cx('size-4 ml-auto', open && 'rotate-180')} />
      </Button>
      <nav
        id={navigationId}
        aria-label={label}
        className={cx(open ? 'block' : 'hidden', 'lg:block', 'pt-3 lg:pt-0', navClassName)}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest('a[href]')) setOpen(false)
        }}
      >
        {children}
      </nav>
    </div>
  )
}

export function ResponsiveNavigation(props: NavigationProps) {
  const { pathname } = useLocation()
  // Reset disclosure state on route changes without remounting the page Outlet.
  return <NavigationDisclosure key={pathname} {...props} />
}

export function AccountMenu({
  role,
  profileTo = '/profile',
}: {
  role: UserRole
  profileTo?: string
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  // A native disclosure rather than an ARIA menu: links and buttons keep normal Tab behavior.
  useEffect(() => {
    function closeOutside(event: Event) {
      const details = detailsRef.current
      if (details?.open && event.target instanceof Node && !details.contains(event.target)) {
        details.open = false
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [])
  return (
    <details
      ref={detailsRef}
      className="relative shrink-0"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
          event.stopPropagation()
        }
      }}
    >
      <summary
        aria-label={`Tài khoản: ${roleLabel(role)}`}
        className={cx(
          'flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden',
          focusRing,
        )}
      >
        <AccountIdentity role={role} />
        <LayoutIcon name="chevron" className="size-4" />
      </summary>
      <div className="absolute top-full right-0 z-30 mt-2 w-60 max-w-[calc(100vw-2rem)] space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
        <p className="px-2 text-xs font-semibold text-slate-500">Tài khoản · {roleLabel(role)}</p>
        <Link
          to={profileTo}
          onClick={() => {
            if (detailsRef.current) detailsRef.current.open = false
          }}
          className={cx(
            'flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700',
            focusRing,
          )}
        >
          <LayoutIcon name="settings" /> Cài đặt tài khoản
        </Link>
        <div className="border-t border-slate-100 pt-2">
          <LogoutButton />
        </div>
      </div>
    </details>
  )
}
