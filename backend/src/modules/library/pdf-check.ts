// Standalone child, executed directly by Node for both source and compiled builds.
import { getDocument, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buffer } from 'node:stream/consumers'

const extract = process.argv[2] === 'extract'
const maxPages = Number(process.argv[3])
const maxText = Number(process.argv[4])
const tooLong = new Error('TEXT_LIMIT_EXCEEDED')

async function pageText(page: PDFPageProxy, remaining: number) {
  const reader = page.streamTextContent().getReader()
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      for (const item of value.items) {
        if (!('str' in item)) continue
        text += item.str
        if (item.hasEOL) text += '\n'
        // Bound intermediate whitespace as well as normalized output.
        if (text.length > maxText * 2 + 1) throw tooLong
      }
    }
  } finally {
    reader.releaseLock()
  }
  text = text.replace(/\r\n?/g, '\n').trim()
  if (text && text.length > remaining) throw tooLong
  if (/[\p{Cs}\0]/u.test(text)) throw new Error('INVALID_PDF')
  return text
}

async function check() {
  const data = new Uint8Array(await buffer(process.stdin))
  const task = getDocument({
    data,
    stopAtErrors: true,
    verbosity: 0,
    useWorkerFetch: false,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
  })
  try {
    const pdf = await task.promise
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > maxPages)
      return false
    const pages: string[] = []
    let remaining = maxText
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      try {
        if (!page.ref || !page.view.every(Number.isFinite)) return false
        if (extract) {
          const text = await pageText(page, remaining)
          if (text) remaining -= text.length + 2 // separator before the next nonempty page
          pages.push(text)
        }
      } finally {
        page.cleanup()
      }
    }
    return pages
  } finally {
    await task.destroy()
  }
}

try {
  const pages = await check()
  if (!pages) process.exitCode = 1
  else if (extract) process.stdout.write(JSON.stringify(pages))
} catch (error) {
  process.exitCode = error === tooLong ? 2 : 1
}
