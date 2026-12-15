import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Busboy } from '@fastify/busboy'
import type { Request } from 'express'
import { AppError } from '../../shared/app-error.js'
import { metadata, type Metadata } from './library.schemas.js'

export const MAX_BYTES = 10 * 1024 * 1024
const MAX_REQUEST = MAX_BYTES + 32768
const invalid = () => new AppError(400, 'VALIDATION_ERROR', 'Invalid multipart document.')
const unsupported = () =>
  new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected a PDF or UTF-8 text file.')
const large = () => new AppError(413, 'PAYLOAD_TOO_LARGE', 'Document exceeds the upload limit.')
type FileInfo = { originalName: string; mimeType: string }
export type Upload = Metadata & FileInfo & { bytes: Buffer }

function checkPdf(bytes: Buffer) {
  const ext = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
  const script = fileURLToPath(new URL('./pdf-check.' + ext, import.meta.url))
  return new Promise<boolean>((resolve) => {
    const child = spawn(
      process.execPath,
      ['--max-old-space-size=128', '--max-semi-space-size=4', script],
      {
        windowsHide: true,
        stdio: ['pipe', 'ignore', 'ignore'],
        env: {},
        timeout: 8000,
        killSignal: 'SIGKILL',
      },
    )
    child.once('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
    child.stdin.on('error', () => resolve(false))
    child.stdin.end(bytes)
  })
}

export async function validateFile({ originalName, mimeType }: FileInfo, bytes: Buffer) {
  if (!bytes.length) throw invalid()
  if (bytes.length > MAX_BYTES) throw large()
  if (!originalName || originalName.length > 255 || /[\p{Cc}\p{Cf}\\/]/u.test(originalName))
    throw invalid()
  if (mimeType === 'text/plain' && /\.txt$/i.test(originalName)) {
    let value: string
    try {
      value = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
    } catch {
      throw invalid()
    }
    if (!value || value.startsWith('%PDF-') || /[^\P{Cc}\t\r\n]/u.test(value)) throw invalid()
    return
  }
  if (mimeType !== 'application/pdf' || !/\.pdf$/i.test(originalName)) throw unsupported()
  const trailer = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(
    bytes.subarray(-1024).toString('latin1'),
  )
  const offset = Number(trailer?.[1])
  if (
    !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0, 10).toString('latin1')) ||
    !trailer ||
    offset <= 0 ||
    offset >= bytes.length ||
    !/^(xref\b|\d+\s+\d+\s+obj\b)/.test(bytes.subarray(offset, offset + 48).toString('latin1')) ||
    !(await checkPdf(bytes))
  )
    throw new AppError(400, 'INVALID_PDF', 'Invalid PDF or over 100 pages.')
}

export async function readUpload(req: Request): Promise<Upload> {
  const contentType = req.get('content-type')
  if (
    !contentType ||
    !/^multipart\/form-data(?:;|$)/i.test(contentType) ||
    req.get('content-encoding')
  )
    throw unsupported()
  if (contentType.length > 256) throw invalid()
  if (Number(req.get('content-length')) > MAX_REQUEST) throw large()
  let parser: InstanceType<typeof Busboy>
  try {
    parser = new Busboy({
      headers: { 'content-type': contentType },
      limits: {
        files: 1,
        fields: 2,
        parts: 3,
        fieldSize: 8192,
        fileSize: MAX_BYTES,
        headerSize: 4096,
        headerPairs: 12,
      },
    })
  } catch {
    throw invalid()
  }
  const fields: Record<string, string> = Object.create(null)
  let file: FileInfo | undefined
  // A single bounded buffer also caps memory for highly fragmented chunked requests.
  const capacity = Math.min(MAX_BYTES, Number(req.get('content-length')) || MAX_BYTES)
  const buffer = Buffer.alloc(capacity)
  let used = 0
  let size = 0
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => fail(new AppError(408, 'UPLOAD_TIMEOUT', 'Upload timed out.')),
      30000,
    )
    function done() {
      clearTimeout(timer)
      req.off('data', count)
      req.off('aborted', bad)
      req.off('error', bad)
    }
    function fail(error: AppError) {
      done()
      req.unpipe(parser)
      req.resume()
      reject(error)
    }
    const bad = () => fail(invalid())
    function count(chunk: Buffer) {
      size += chunk.length
      if (size > MAX_REQUEST) fail(large())
    }
    parser.on('field', (name, value, short, truncated) => {
      if (short || truncated || !['title', 'tagIds'].includes(name) || Object.hasOwn(fields, name))
        return bad()
      fields[name] = value
    })
    parser.on('file', (name, stream, originalName, encoding, mimeType) => {
      stream.on('error', bad)
      stream.on('limit', () => fail(large()))
      if (name !== 'file' || !originalName || !['7bit', '8bit', 'binary'].includes(encoding)) {
        stream.resume()
        return bad()
      }
      file = { originalName, mimeType }
      stream.on('data', (chunk: Buffer) => {
        if (used + chunk.length > capacity) return fail(large())
        used += chunk.copy(buffer, used)
      })
    })
    parser.on('partsLimit', bad).on('filesLimit', bad).on('fieldsLimit', bad).on('error', bad)
    parser.once('finish', () => {
      done()
      resolve()
    })
    req.once('aborted', bad).once('error', bad).on('data', count).pipe(parser)
  })
  if (!file) throw invalid()
  let tagIds: unknown
  try {
    if (fields.tagIds !== undefined) tagIds = JSON.parse(fields.tagIds)
  } catch {
    throw invalid()
  }
  const input = metadata.parse({ title: fields.title, tagIds })
  const bytes = buffer.subarray(0, used)
  await validateFile(file, bytes)
  return { ...input, ...file, bytes }
}
