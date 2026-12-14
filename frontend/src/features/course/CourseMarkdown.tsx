import { type ReactNode } from 'react'
import { safeHttpsUrl } from './course-data'
// Deliberately limited Markdown subset. No HTML parsing, remote images or iframe.
// All unmatched syntax remains React text, never markup or a script.
function inline(value: string): ReactNode[] {
  const tokens = value.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g)
  return tokens.map((token, i) => {
    if (/^`[^`]+`$/.test(token))
      return (
        <code key={i} className="rounded bg-slate-100 px-1 font-mono text-sm">
          {token.slice(1, -1)}
        </code>
      )
    if (/^\*\*[^*]+\*\*$/.test(token)) return <strong key={i}>{token.slice(2, -2)}</strong>
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
    const href = link ? safeHttpsUrl(link[2] ?? null) : null
    if (link && href)
      return (
        <a
          key={i}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-700 underline break-all"
        >
          {link[1]}
        </a>
      )
    return token
  })
}
export function CourseMarkdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ''
    if (line.startsWith('```')) {
      const code: string[] = []
      const start = index
      while (++index < lines.length && !lines[index]?.startsWith('```'))
        code.push(lines[index] ?? '')
      blocks.push(
        <pre
          key={start}
          tabIndex={0}
          aria-label="Đoạn mã"
          className="max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-indigo-600 rounded-lg bg-slate-900 p-4 text-sm text-slate-100"
        >
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      blocks.push(
        <h3
          key={index}
          className={`${heading[1]?.length === 1 ? 'text-xl' : 'text-lg'} font-semibold`}
        >
          {inline(heading[2] ?? '')}
        </h3>,
      )
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      const items: ReactNode[] = []
      const start = index
      while (index < lines.length && /^[-*]\s+/.test(lines[index] ?? '')) {
        items.push(<li key={index}>{inline((lines[index] ?? '').slice(2))}</li>)
        index++
      }
      index--
      blocks.push(
        <ul key={start} className="list-disc space-y-1 pl-6">
          {items}
        </ul>,
      )
      continue
    }
    if (line.trim())
      blocks.push(
        <p key={index} className="whitespace-pre-wrap break-words">
          {inline(line)}
        </p>,
      )
  }
  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere] leading-relaxed text-slate-800">
      {blocks.length ? blocks : <p className="text-slate-500">Chưa có nội dung văn bản.</p>}
    </div>
  )
}
export function LessonVideo({ url }: { url: string | null }) {
  const href = safeHttpsUrl(url)
  return href ? (
    <a
      className="inline-flex max-w-full rounded-lg border border-indigo-200 px-3 py-2 font-medium text-indigo-700 underline"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      Mở video bài học (trang ngoài)
    </a>
  ) : null
}
