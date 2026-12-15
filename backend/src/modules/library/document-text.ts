import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_TEXT = 100_000
const MAX_PAGES = 100
// Even JSON-escaped UTF-16 units occupy at most six bytes each.
const MAX_OUTPUT_BYTES = MAX_TEXT * 6 + MAX_PAGES * 4 + 2

const failure = z.enum([
  'INVALID_TEXT_ENCODING',
  'INVALID_TEXT_CONTENT',
  'EMPTY_DOCUMENT',
  'INVALID_PDF',
  'UNSUPPORTED_SCANNED_PDF',
  'UNSUPPORTED_MEDIA_TYPE',
  'FILE_TOO_LARGE',
  'TEXT_LIMIT_EXCEEDED',
  'CHUNK_LIMIT_EXCEEDED',
  'STORAGE_UNAVAILABLE',
  'PROCESSING_TIMEOUT',
  'PROCESSING_FAILED',
  'EMBEDDING_FAILED',
])
export type FailureCode = z.infer<typeof failure>
export function publicFailure(reason: string | null): FailureCode {
  return failure.safeParse(reason).data ?? 'PROCESSING_FAILED'
}
export class ProcessingError extends Error {
  constructor(readonly code: FailureCode) {
    super(code)
  }
}

export type Segment = { page: number | null; text: string }

export function decodeText(bytes: Buffer) {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ProcessingError('INVALID_TEXT_ENCODING')
  }
  if (/[^\P{Cc}\t\r\n]/u.test(text) || text.trimStart().startsWith('%PDF-'))
    throw new ProcessingError('INVALID_TEXT_CONTENT')
  text = text.trim()
  if (!text) throw new ProcessingError('EMPTY_DOCUMENT')
  return text
}

function checkStructure(bytes: Buffer) {
  const trailer = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(
    bytes.subarray(-1024).toString('latin1'),
  )
  const offset = Number(trailer?.[1])
  if (
    !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0, 10).toString('latin1')) ||
    !trailer ||
    offset <= 0 ||
    offset >= bytes.length ||
    !/^(xref\b|\d+\s+\d+\s+obj\b)/.test(bytes.subarray(offset, offset + 48).toString('latin1'))
  )
    throw new ProcessingError('INVALID_PDF')
}

// Upload validates the page tree only. Extraction additionally returns bounded page strings.
export async function parsePdf(bytes: Buffer, mode: 'check' | 'extract') {
  if (bytes.length > MAX_BYTES) throw new ProcessingError('FILE_TOO_LARGE')
  checkStructure(bytes)
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const script = fileURLToPath(new URL('./pdf-check.' + ext, import.meta.url))
  const output = await new Promise<Buffer>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--max-old-space-size=128',
        '--max-semi-space-size=4',
        script,
        mode,
        String(MAX_PAGES),
        String(MAX_TEXT),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: {} },
    )
    let failure: FailureCode | undefined
    const parts: Buffer[] = []
    let length = 0
    function stop(code: FailureCode) {
      failure ??= code
      child.kill('SIGKILL')
    }
    const timer = setTimeout(() => stop('PROCESSING_TIMEOUT'), mode === 'check' ? 8000 : 15000)
    child.stdout.on('data', (chunk: Buffer) => {
      length += chunk.length
      if (length > MAX_OUTPUT_BYTES) stop('TEXT_LIMIT_EXCEEDED')
      else parts.push(chunk)
    })
    child.on('error', () => {
      failure ??= 'PROCESSING_FAILED'
    })
    child.stdout.on('error', () => stop('PROCESSING_FAILED'))
    child.stdin.on('error', () => stop('INVALID_PDF'))
    child.once('close', (code) => {
      clearTimeout(timer)
      if (failure || code !== 0)
        reject(new ProcessingError(failure ?? (code === 2 ? 'TEXT_LIMIT_EXCEEDED' : 'INVALID_PDF')))
      else resolve(Buffer.concat(parts))
    })
    child.stdin.end(bytes)
  })
  if (mode === 'check') return []
  try {
    return z
      .array(z.string())
      .min(1)
      .max(MAX_PAGES)
      .parse(JSON.parse(output.toString('utf8')))
  } catch {
    throw new ProcessingError('INVALID_PDF')
  }
}

export async function extractDocument(mimeType: string, bytes: Buffer): Promise<Segment[]> {
  if (bytes.length > MAX_BYTES) throw new ProcessingError('FILE_TOO_LARGE')
  if (mimeType === 'text/plain') {
    const value = decodeText(bytes)
    if (value.length > MAX_TEXT * 2) throw new ProcessingError('TEXT_LIMIT_EXCEEDED')
    const text = value.replace(/\r\n?/g, '\n')
    if (text.length > MAX_TEXT) throw new ProcessingError('TEXT_LIMIT_EXCEEDED')
    return [{ page: null, text }]
  }
  if (mimeType !== 'application/pdf') throw new ProcessingError('UNSUPPORTED_MEDIA_TYPE')
  const pages = await parsePdf(bytes, 'extract')
  const segments = pages.map((text, i) => ({ page: i + 1, text })).filter((s) => s.text)
  if (!segments.length) throw new ProcessingError('UNSUPPORTED_SCANNED_PDF')
  return segments
}
