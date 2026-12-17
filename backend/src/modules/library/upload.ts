import { readMultipart } from '../../shared/multipart.js'
import type { Request } from 'express'
import { AppError } from '../../shared/app-error.js'
import { metadata, type Metadata } from './library.schemas.js'
import { decodeText, MAX_BYTES, parsePdf } from './document-text.js'

export { MAX_BYTES } from './document-text.js'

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
  const { file, fields, bytes } = await readMultipart(req, MAX_BYTES, ['title', 'tagIds'])
  let tagIds: unknown
  try {
    if (fields.tagIds !== undefined) tagIds = JSON.parse(fields.tagIds)
  } catch {
    throw invalid()
  }
  const input = metadata.parse({ title: fields.title, tagIds })
  await validateFile(file, bytes)
  return { ...input, ...file, bytes }
}
