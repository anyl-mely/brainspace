import { passwordMessages } from '../../features/auth/password-policy'
import { cx, fieldClass } from '../ui/styles'
import { useId, useState, type ComponentPropsWithoutRef } from 'react'

type PasswordFieldProps = Omit<ComponentPropsWithoutRef<'input'>, 'type'> & {
  label: string

  hint?: string
}

export function PasswordField({
  label,
  id,
  className,
  disabled,
  hint,
  onInvalid,
  onInput,
  'aria-describedby': describedBy,
  ...props
}: PasswordFieldProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const hintId = `${inputId}-hint`
  const description =
    [describedBy, hint ? hintId : undefined].filter(Boolean).join(' ') || undefined
  const [visible, setVisible] = useState(false)
  const action = `${visible ? 'Ẩn' : 'Hiện'} ${label.toLowerCase()}`

  return (
    <div className="block text-sm font-medium">
      <label htmlFor={inputId} className="block">
        {label}
      </label>
      <div className="relative">
        <input
          {...props}
          id={inputId}
          aria-describedby={description}
          onInvalid={(event) => {
            if (event.currentTarget.validity.valueMissing)
              event.currentTarget.setCustomValidity(passwordMessages.empty)
            onInvalid?.(event)
          }}
          onInput={(event) => {
            event.currentTarget.setCustomValidity('')
            onInput?.(event)
          }}
          type={visible ? 'text' : 'password'}
          disabled={disabled}
          className={cx(className ?? fieldClass, 'pr-12')}
        />
        <button
          type="button"
          aria-label={action}
          aria-controls={inputId}
          title={action}
          disabled={disabled}
          onClick={() => setVisible((value) => !value)}
          className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-50"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            {visible ? (
              <>
                <path d="M3 3l18 18M10.58 10.59a2 2 0 0 0 2.83 2.83M9.88 5.09A10.94 10.94 0 0 1 12 5c7 0 10 7 10 7a13.1 13.1 0 0 1-1.67 2.68M6.1 6.1C3.4 8 2 12 2 12s3 7 10 7a10.4 10.4 0 0 0 5.9-1.9" />
              </>
            ) : (
              <>
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </>
            )}
          </svg>
        </button>
      </div>
      {hint && (
        <p id={hintId} className="mt-1 text-xs font-normal text-slate-500">
          {hint}
        </p>
      )}
    </div>
  )
}
