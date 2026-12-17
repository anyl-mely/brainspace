import { createHash } from 'node:crypto'
import type { Request } from 'express'
import sharp from 'sharp'
import { AppError } from '../../shared/app-error.js'
import { readMultipart } from '../../shared/multipart.js'
import { parsePdf } from '../library/document-text.js'
import { fileLimit, fileFields } from './schemas.js'

const invalid = () => new AppError(400, 'INVALID_EVIDENCE', 'Invalid evidence.')
const tooLarge = () => new AppError(413, 'PAYLOAD_TOO_LARGE', 'Evidence too large.')
const unsupported = () => new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected PDF, JPEG or PNG.')
export const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export async function validateEvidence(originalName: string, mime: string, bytes: Buffer) {
  if (
    !bytes.length ||
    !originalName ||
    originalName.length > 200 ||
    /[\p{Cc}\p{Cf}\p{Cs}\\/:\uFFFD]/u.test(originalName) ||
    originalName.includes('..')
  )
    throw invalid()
  if (bytes.length > fileLimit) throw tooLarge()
  if (mime === 'application/pdf' && /\.pdf$/i.test(originalName)) {
    try {
      await parsePdf(bytes, 'check')
    } catch {
      throw invalid()
    }
    return bytes
  }
  const png = mime === 'image/png' && /\.png$/i.test(originalName)
  const jpeg = mime === 'image/jpeg' && /\.jpe?g$/i.test(originalName)
  if (!png && !jpeg) throw unsupported()
  const signature = png ? Buffer.from('89504e470d0a1a0a', 'hex') : Buffer.from('ffd8ff', 'hex')
  if (!bytes.subarray(0, signature.length).equals(signature)) throw unsupported()
  // libvips can expose only the first APNG frame. Reject animation chunks too.
  if (png) {
    for (let p = 8; p + 12 <= bytes.length;) {
      const kind = bytes.toString('latin1', p + 4, p + 8)
      if (kind === 'acTL' || kind === 'fcTL') throw invalid()
      p += 12 + bytes.readUInt32BE(p)
      if (kind === 'IEND') break
    }
  }
  let output: Buffer
  try {
    const image = sharp(bytes, { failOn: 'warning', limitInputPixels: 12000000 })
    const meta = await image.metadata()
    if (
      meta.format !== (png ? 'png' : 'jpeg') ||
      !meta.width ||
      !meta.height ||
      meta.width * meta.height > 12000000 ||
      (meta.pages ?? 1) !== 1
    )
      throw invalid()
    // Preserve resolution and orientation, strip metadata.
    output = await (png ? image.rotate().png() : image.rotate().jpeg({ quality: 90 })).toBuffer()
  } catch {
    throw invalid()
  }
  if (output.length > fileLimit) throw tooLarge()
  return output
}
export async function uploadInput(req: Request) {
  const { fields, file, bytes } = await readMultipart(
    req,
    fileLimit,
    ['evidenceType', 'requestKey', 'expectedVersion'],
    true,
  )
  const input = fileFields.parse(fields)
  return {
    ...input,
    mimeType: file.mimeType,
    bytes: await validateEvidence(file.originalName, file.mimeType, bytes),
  }
}
export type Upload = Awaited<ReturnType<typeof uploadInput>>
