import { Busboy } from '@fastify/busboy'
import type { Request } from 'express'
import { AppError } from '../../shared/app-error.js'
import { metadata, type Metadata } from './library.schemas.js'
import { decodeText, MAX_BYTES, parsePdf } from './document-text.js'

export { MAX_BYTES } from './document-text.js'

const MAX_REQUEST = MAX_BYTES + 32768
const invalid = () => new AppError(400, 'VALIDATION_ERROR', 'Invalid multipart document.')
const unsupported = () =>
  new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected a PDF or UTF-8 text file.')
const large = () => new AppError(413, 'PAYLOAD_TOO_LARGE', 'Document exceeds the upload limit.')
type FileInfo = { originalName: string; mimeType: string }
export type Upload = Metadata & FileInfo & { bytes: Buffer }

export async function validateFile({ originalName, mimeType }: FileInfo, bytes: Buffer) {
  if (!bytes.length) throw invalid()
  if (bytes.length > MAX_BYTES) throw large()
  if (!originalName || originalName.length > 255 || /[\p{Cc}\p{Cf}\\/]/u.test(originalName))
    throw invalid()
  if (mimeType === 'text/plain' && /\.txt$/i.test(originalName)) {
    try {
      decodeText(bytes)
    } catch {
      throw invalid()
    }
    return
  }
  if (mimeType !== 'application/pdf' || !/\.pdf$/i.test(originalName)) throw unsupported()
  try {
    await parsePdf(bytes, 'check')
  } catch {
    throw new AppError(400, 'INVALID_PDF', 'Invalid PDF or over 100 pages.')
  }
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
