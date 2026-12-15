import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { AppError } from '../../shared/app-error.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { managedKey, unavailable } from './document-cleanup.js'
import { missing, roles, visible } from './library-db.js'
import { MAX_BYTES } from './upload.js'

export function createDownload(db: Database, storage: ObjectStorage, now = Date.now) {
  const key = randomBytes(32)
  const sign = (actor: AuthIdentity, id: string, expires: number) =>
    createHmac('sha256', key)
      .update([actor.id, actor.sessionId, id, expires].join(':'))
      .digest('hex')
  async function find(actor: AuthIdentity, id: string) {
    const row = await db.document.findFirst({
      where: { id, ownerId: actor.id, ...visible },
      select: { objectKey: true, sizeBytes: true, mimeType: true },
    })
    if (!row) throw missing()
    return row
  }
  return {
    async issue(actor: AuthIdentity, id: string) {
      await find(actor, id)
      const expires = now() + 60000
      return {
        grant: expires + '.' + sign(actor, id, expires),
        expiresAt: new Date(expires).toISOString(),
      }
    },
    async deliver(actor: AuthIdentity, id: string, grant: string) {
      const row = await find(actor, id)
      const expires = Number(grant.slice(0, 13))
      if (!timingSafeEqual(Buffer.from(sign(actor, id, expires)), Buffer.from(grant.slice(14))))
        throw missing()
      const expired = () => new AppError(409, 'GRANT_EXPIRED', 'Request a new download grant.')
      if (now() >= expires) throw expired()
      const bytes = await storage.read(managedKey(actor.id, row.objectKey), MAX_BYTES).catch(() => {
        throw unavailable()
      })
      if (
        !bytes ||
        bytes.length !== row.sizeBytes ||
        !['application/pdf', 'text/plain'].includes(row.mimeType)
      )
        throw unavailable()
      // A slow read may have raced with revocation, expiry or deletion.
      await requireRole(db, actor, roles)
      if ((await find(actor, id)).objectKey !== row.objectKey) throw missing()
      if (now() >= expires) throw expired()
      return { bytes, mimeType: row.mimeType }
    },
  }
}
