import { randomUUID } from 'node:crypto'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import type { createAccountService } from './account.service.js'
import { MAX_AVATAR_OUTPUT, normalizeAvatar } from './avatar-image.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const prefix = '/api/v1/users/me/avatar/'
export function managedAvatarVersion(reference: string | null): string | null {
  if (!reference?.startsWith(prefix)) return null
  const version = reference.slice(prefix.length)
  return uuid.test(version) ? version : null
}
export function avatarObjectKey(owner: string, version: string): string {
  if (!uuid.test(owner) || !uuid.test(version)) throw new Error('Invalid avatar key.')
  return `avatars/${owner}/${version}.webp`
}
const unavailable = () =>
  new AppError(503, 'STORAGE_UNAVAILABLE', 'Avatar storage is temporarily unavailable.')

export function createAvatarService(
  storage: ObjectStorage,
  account: Pick<ReturnType<typeof createAccountService>, 'profile' | 'replaceAvatar'>,
) {
  async function cleanup(owner: string, reference: string | null) {
    const version = managedAvatarVersion(reference)
    if (!version) return // Legacy third-party URL: never fetch or delete it.
    try {
      await storage.remove(avatarObjectKey(owner, version))
    } catch {
      console.warn(JSON.stringify({ event: 'avatar_cleanup_pending' }))
    }
  }
  let processing = 0
  return {
    async read(identity: AuthIdentity, version: string) {
      const current = await account.profile(identity)
      if (!uuid.test(version) || managedAvatarVersion(current.avatarUrl) !== version)
        throw new AppError(404, 'NOT_FOUND', 'Avatar not found.')
      const bytes = await storage
        .read(avatarObjectKey(identity.id, version), MAX_AVATAR_OUTPUT)
        .catch(() => {
          throw unavailable()
        })
      if (!bytes) throw new AppError(404, 'NOT_FOUND', 'Avatar not found.')
      return { contentType: 'image/webp' as const, base64: bytes.toString('base64') }
    },
    async upload(identity: AuthIdentity, bytes: Buffer, type: string) {
      if (processing >= 2)
        throw new AppError(429, 'RATE_LIMITED', 'Image processing is busy. Try again later.')
      processing++
      try {
        const previous = await account.profile(identity)
        const normalized = await normalizeAvatar(bytes, type)
        const version = randomUUID()
        const next = prefix + version
        await storage.put(avatarObjectKey(identity.id, version), normalized).catch(() => {
          throw unavailable()
        })
        let updated
        try {
          // The transaction checks the session again and compares the old reference.
          updated = await account.replaceAvatar(identity, previous.avatarUrl, next)
        } catch (error) {
          // A known rejection cannot have committed. For an ambiguous DB/transport
          // failure, retain the object for reconciliation rather than delete live data.
          if (error instanceof AppError && [401, 403, 409].includes(error.status))
            await cleanup(identity.id, next)
          else console.warn(JSON.stringify({ event: 'avatar_reconciliation_pending' }))
          throw error
        }
        await cleanup(identity.id, previous.avatarUrl)
        return updated
      } finally {
        processing--
      }
    },
    async remove(identity: AuthIdentity) {
      const previous = await account.profile(identity)
      const updated = await account.replaceAvatar(identity, previous.avatarUrl, null)
      await cleanup(identity.id, previous.avatarUrl)
      return updated
    },
  }
}
