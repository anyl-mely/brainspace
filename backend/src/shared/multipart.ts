import { Busboy } from '@fastify/busboy'
import type { Request } from 'express'
import { AppError } from './app-error.js'

type FileInfo = { originalName: string; mimeType: string }
export async function readMultipart(
  req: Request,
  maxBytes: number,
  names: string[],
  preservePath = false,
) {
  const invalid = () => new AppError(400, 'VALIDATION_ERROR', 'Invalid multipart request.')
  const large = () => new AppError(413, 'PAYLOAD_TOO_LARGE', 'Upload exceeds the limit.')
  const unsupported = () =>
    new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Multipart form data required.')
  const maxRequest = maxBytes + 32768
  const contentType = req.get('content-type')
  if (
    !contentType ||
    !/^multipart\/form-data(?:;|$)/i.test(contentType) ||
    req.get('content-encoding')
  )
    throw unsupported()
  if (contentType.length > 256) throw invalid()
  if (Number(req.get('content-length')) > maxRequest) throw large()
  let parser: InstanceType<typeof Busboy>
  try {
    parser = new Busboy({
      preservePath,
      headers: { 'content-type': contentType },
      limits: {
        files: 1,
        fields: names.length,
        parts: names.length + 1,
        fieldSize: 8192,
        fileSize: maxBytes,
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
  const capacity = Math.min(maxBytes, Number(req.get('content-length')) || maxBytes)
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
      if (size > maxRequest) fail(large())
    }
    parser.on('field', (name, value, short, truncated) => {
      if (short || truncated || !names.includes(name) || Object.hasOwn(fields, name)) return bad()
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
  return { file, fields, bytes: buffer.subarray(0, used) }
}
