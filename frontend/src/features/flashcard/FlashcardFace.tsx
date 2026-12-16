import { useId, useState, type Ref } from 'react'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { cx, focusRing } from '../../components/ui/styles'

type Props = {
  number: number
  front: string
  back: string
  study?: { flipped: boolean; flip: () => void; locked: boolean; ref: Ref<HTMLButtonElement> }
}

export function FlashcardFace({ number, front, back, study }: Props) {
  const [localFace, setLocalFace] = useState(false)
  const flipped = study?.flipped ?? localFace
  const contentId = useId()
  const side = flipped ? 'Mặt sau' : 'Mặt trước'
  return (
    <button
      type="button"
      aria-label={`Lật thẻ ${number} · ${side} · ${flipped ? 'Xem câu hỏi' : 'Xem đáp án'}`}
      aria-describedby={contentId}
      ref={study?.ref}
      disabled={study?.locked}
      onClick={study?.flip ?? (() => setLocalFace((value) => !value))}
      className={cx(
        'group flex min-h-56 w-full flex-1 cursor-pointer flex-col items-center gap-5 rounded-t-xl px-4 py-4 text-center [overflow-wrap:anywhere] sm:min-h-60 sm:px-5 sm:py-5',
        'bg-linear-to-b to-white motion-safe:transition-colors',
        study && 'scroll-mt-3 max-sm:min-h-48 max-sm:gap-3 max-sm:py-3',
        flipped ? 'from-teal-50 hover:from-teal-100' : 'from-indigo-50 hover:from-indigo-100',
        focusRing,
      )}
    >
      <span className="flex w-full flex-wrap items-center justify-between gap-2 text-sm font-semibold">
        <span className="text-slate-600">Thẻ {String(number).padStart(2, '0')}</span>
        <span
          className={cx(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs',
            flipped ? 'bg-teal-100 text-teal-800' : 'bg-indigo-100 text-indigo-800',
          )}
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
          {side}
        </span>
      </span>
      <span id={contentId} aria-live="polite" aria-atomic="true" className="my-auto w-full">
        <span
          key={side}
          dir="auto"
          className={cx(
            'mx-auto block max-w-prose text-pretty whitespace-pre-wrap text-slate-900',
            'motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:starting:translate-y-1 motion-safe:starting:opacity-50',
            flipped ? 'text-base leading-relaxed' : 'text-lg font-semibold sm:text-xl',
          )}
        >
          {flipped ? back : front}
        </span>
      </span>
      <span
        className={cx(
          'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border bg-white px-4 text-sm font-semibold motion-safe:transition-colors',
          flipped
            ? 'border-teal-200 text-teal-800 group-hover:bg-teal-50'
            : 'border-indigo-200 text-indigo-700 group-hover:bg-indigo-50',
        )}
      >
        <LayoutIcon
          name="flip"
          className={cx(
            'size-4 motion-safe:transition-transform motion-safe:duration-200',
            flipped && 'rotate-180',
          )}
        />
        Lật thẻ
      </span>
    </button>
  )
}
