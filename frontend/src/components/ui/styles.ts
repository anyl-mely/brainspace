// Shared visual tokens expressed as static Tailwind classes.
export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600'
export const panelClass =
  'space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6'
export const fieldClass =
  'mt-1 min-h-11 w-full rounded-lg border border-[color:var(--field-border,var(--color-slate-300))] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 disabled:cursor-not-allowed disabled:bg-slate-100 aria-invalid:border-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-600'
export const strongFieldBorders = '[--field-border:var(--color-slate-500)]'
export const buttonBase = `inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`
export const buttonVariants = {
  primary: 'bg-indigo-600 text-white enabled:hover:bg-indigo-700',
  secondary: 'border border-slate-300 bg-white text-slate-800 enabled:hover:bg-slate-50',
  warning: 'border border-amber-700 bg-amber-100 text-amber-900 enabled:hover:bg-amber-200',
  danger: 'bg-red-700 text-white enabled:hover:bg-red-800',
  destructive: 'border border-red-200 bg-red-50 text-red-800 enabled:hover:bg-red-100',
  ghost: 'text-indigo-700 enabled:hover:bg-indigo-50',
} as const
export const primaryLinkClass = `${buttonBase} ${buttonVariants.primary} hover:bg-indigo-700`
export const secondaryLinkClass = `${buttonBase} ${buttonVariants.secondary} hover:bg-slate-50`

export const tableScrollClass = 'relative overflow-x-auto'
export const learningProgressClass =
  'block appearance-none overflow-hidden rounded-full bg-slate-200 [&::-moz-progress-bar]:bg-indigo-600 [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:bg-indigo-600'
