// Separate process. Only the exit status crosses the validation boundary.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { buffer } from 'node:stream/consumers'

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
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 100) return false
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      if (!page.ref || !page.view.every(Number.isFinite)) return false
      page.cleanup()
    }
    return true
  } finally {
    await task.destroy()
  }
}
process.exitCode = (await check().catch(() => false)) ? 0 : 1
