import { useLayoutEffect, useRef, useState } from 'react'
import { LayoutIcon } from '../../components/layout/LayoutChrome'
import { cx, focusRing } from '../../components/ui/styles'
import type { Outline } from './course-data'

export function Curriculum({
  outline,
  current,
  onSelect,
}: {
  outline: Outline
  current: string
  onSelect: (id: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const activeButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    // Reveal the active item inside the list without scrolling the page.
    const panel = list.current
    const item = activeButton.current
    if (!panel || !item || !panel.clientHeight) return
    if (
      item.offsetTop < panel.scrollTop ||
      item.offsetTop + item.offsetHeight > panel.scrollTop + panel.clientHeight
    ) {
      panel.scrollTop = item.offsetTop - Math.max(0, (panel.clientHeight - item.offsetHeight) / 2)
    }
  }, [current, expanded])
  const completed = new Set(outline.completedIds)
  return (
    <aside className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 shadow-sm xl:sticky xl:top-4">
      <h2 className="hidden p-2 font-semibold xl:block">Nội dung khóa học</h2>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="curriculum"
        onClick={() => setExpanded(!expanded)}
        className={cx(
          'flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left font-semibold xl:hidden',
          focusRing,
        )}
      >
        Nội dung khóa học
        <LayoutIcon name="chevron" className={cx('size-5 shrink-0', expanded && 'rotate-180')} />
      </button>
      <button
        className={cx(
          'sr-only focus:not-sr-only focus:rounded-lg focus:p-2 focus:text-indigo-700',
          focusRing,
        )}
        type="button"
        onClick={() => {
          setExpanded(false)
          onSelect(current)
        }}
      >
        Đến bài đang học
      </button>
      <div
        ref={list}
        id="curriculum"
        className={cx(
          'relative max-h-[50dvh] space-y-4 overflow-y-auto p-1 xl:block xl:max-h-[calc(100dvh-7rem)]',
          !expanded && 'hidden',
        )}
      >
        {outline.chapters.map((ch) => (
          <section key={ch.id}>
            <h3 className="px-2 text-sm font-semibold text-slate-700">{ch.title}</h3>
            <ul className="mt-1 space-y-1">
              {ch.lessons.map((item) => {
                const done = completed.has(item.id)
                const active = current === item.id
                return (
                  <li key={item.id}>
                    <button
                      ref={active ? activeButton : undefined}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'flex min-h-11 w-full items-start gap-2 rounded-lg p-2 text-left text-sm',
                        focusRing,
                        active ? 'bg-indigo-50 font-semibold text-indigo-800' : 'hover:bg-slate-50',
                      )}
                      onClick={() => {
                        setExpanded(false)
                        onSelect(item.id)
                      }}
                    >
                      <span
                        aria-hidden="true"
                        className={done ? 'font-bold text-green-700' : 'text-slate-500'}
                      >
                        {done ? '✓' : '○'}
                      </span>
                      <span className="min-w-0">
                        {item.title}
                        <span className="sr-only">
                          {done ? ', đã hoàn thành' : ', chưa hoàn thành'}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  )
}
