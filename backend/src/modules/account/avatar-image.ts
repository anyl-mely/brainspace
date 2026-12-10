import sharp from 'sharp'
import { AppError } from '../../shared/app-error.js'

export const MAX_AVATAR_INPUT = 2 * 1024 * 1024
export const MAX_AVATAR_OUTPUT = 256 * 1024
export const AVATAR_SIZE = 384
const MAX_PIXELS = 12_000_000
const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' } as const
export function isAvatarMediaType(value: string): value is keyof typeof formats {
  return Object.hasOwn(formats, value)
}
function matchesSignature(bytes: Buffer, type: keyof typeof formats) {
  if (type === 'image/jpeg') return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  if (type === 'image/png')
    return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  return (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}
const invalid = () => new AppError(400, 'INVALID_AVATAR', 'Invalid or unsupported avatar image.')
export async function normalizeAvatar(bytes: Buffer, type: string): Promise<Buffer> {
  if (!isAvatarMediaType(type))
    throw new AppError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Only JPEG, PNG and WebP images are accepted.',
    )
  if (bytes.length > MAX_AVATAR_INPUT)
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Avatar exceeds the size limit.')
  // Do not pass arbitrary SVG/PDF/text to a general-purpose decoder.
  if (!matchesSignature(bytes, type)) throw invalid()
  try {
    const image = sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_PIXELS })
    const info = await image.metadata()
    if (
      info.format !== formats[type] ||
      !info.width ||
      !info.height ||
      info.width * info.height > MAX_PIXELS ||
      (info.pages ?? 1) !== 1
    )
      throw invalid()
    // Rotate using orientation metadata; decode and re-encode only pixels, not EXIF/GPS.
    const normalized = await image
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' })
      .webp({ quality: 82 })
      .toBuffer()
    if (normalized.length === 0 || normalized.length > MAX_AVATAR_OUTPUT) throw invalid()
    return normalized
  } catch {
    throw invalid()
  }
}
