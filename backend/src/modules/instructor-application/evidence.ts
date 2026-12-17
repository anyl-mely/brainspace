import type { Database } from '../../database/client.js'
import type { ObjectStorage } from '../../storage/object-storage.js'
import { AppError } from '../../shared/app-error.js'
import {
  type Actor,
  draft,
  expired,
  fileSelect,
  guard,
  increment,
  locked,
  publicFile,
  scope,
  transaction,
} from './service.js'
import { conflict, evidenceId, fileLimit, missing, objectKey, unavailable } from './schemas.js'
import { digest, type Upload } from './upload.js'
import { purge } from './cleanup.js'

const capacity = () => new AppError(429, 'EVIDENCE_LIMIT', 'Evidence capacity reached.')
const lease = 120000
export function createEvidenceService(db: Database, storage: ObjectStorage, clock = Date.now) {
  async function find(actor: Actor, applicationId: string, id: string) {
    return transaction(db, async (tx) => {
      await guard(tx, actor)
      const row = await tx.instructorApplicationEvidence.findFirst({
        where: { id, applicationId, application: scope(actor) },
        select: {
          ...fileSelect,
          objectKey: true,
          sha256: true,
          application: { select: { reviewedAt: true, withdrawnAt: true } },
        },
      })
      if (!row || row.objectKey !== objectKey(applicationId, id)) throw missing()
      return { file: publicFile(row, expired(row.application, clock())), row }
    })
  }
  async function discard(id: string) {
    // Never delete based on a thrown commit alone. If finalize actually committed
    // this conditional update and the purge check both leave AVAILABLE untouched.
    await db.instructorApplicationEvidence.updateMany({
      where: { id, status: 'UPLOADING' },
      data: { status: 'DELETING', cleanupAfter: new Date(clock()) },
    })
    await purge(db, storage, id, clock())
  }
  return {
    async get(actor: Actor, app: string, id: string) {
      return (await find(actor, app, id)).file
    },
    async read(actor: Actor, app: string, id: string, signal: AbortSignal) {
      const { row, file } = await find(actor, app, id)
      if (file.state !== 'READY') throw missing()
      const bytes = await storage.read(row.objectKey, fileLimit, signal).catch(() => {
        throw unavailable()
      })
      if (!bytes || bytes.length !== file.sizeBytes || digest(bytes) !== row.sha256)
        throw unavailable()
      const again = await find(actor, app, id)
      if (again.file.state !== 'READY' || again.row.sha256 !== row.sha256 || signal.aborted)
        throw missing()
      return { mimeType: file.mimeType, bytes }
    },
    async upload(actor: Actor, applicationId: string, input: Upload, signal: AbortSignal) {
      const { expectedVersion, requestKey, evidenceType, mimeType, bytes } = input
      const id = evidenceId(actor.id, applicationId, requestKey),
        key = objectKey(applicationId, id)
      const prior = await transaction(db, async (tx) => {
        const application = await locked(tx, actor, applicationId)
        const prev = await tx.instructorApplicationEvidence.findFirst({
          where: { id, applicationId },
          select: fileSelect,
        })
        if (prev) {
          if (prev.status !== 'AVAILABLE' || expired(application, clock())) throw conflict()
          return publicFile(prev, false)
        }
        draft(application, expectedVersion, clock())
        const active = await tx.instructorApplicationEvidence.findMany({
          where: { applicationId, status: { in: ['UPLOADING', 'AVAILABLE'] } },
          select: { sizeBytes: true, status: true },
        })
        if (active.some((f) => f.status === 'UPLOADING')) throw conflict()
        if (
          active.length >= 3 ||
          active.reduce((s, r) => s + r.sizeBytes, bytes.length) > 2 * fileLimit
        )
          throw capacity()
        const retained = await tx.instructorApplicationEvidence.aggregate({
          where: { application: { applicantId: actor.id }, status: { not: 'DELETED' } },
          _sum: { sizeBytes: true },
        })
        if ((retained._sum.sizeBytes ?? 0) + bytes.length > 4 * fileLimit) throw capacity()
        if (signal.aborted) throw unavailable()
        await tx.instructorApplicationEvidence.create({
          data: {
            id,
            applicationId,
            evidenceType,
            mimeType,
            sizeBytes: bytes.length,
            sha256: digest(bytes),
            objectKey: key,
            cleanupAfter: new Date(clock() + lease),
          },
          select: { id: true },
        })
        return null
      })
      if (prior) return prior
      try {
        await storage.put(key, bytes).catch(() => {
          throw unavailable()
        })
        return await transaction(db, async (tx) => {
          const row = await locked(tx, actor, applicationId)
          draft(row, expectedVersion, clock())
          if (signal.aborted) throw unavailable()
          const changed = await tx.instructorApplicationEvidence.updateMany({
            where: {
              id,
              applicationId,
              status: 'UPLOADING',
              cleanupAfter: { gt: new Date(clock()) },
            },
            data: { status: 'AVAILABLE', cleanupAfter: null },
          })
          if (!changed.count) throw conflict()
          await tx.instructorApplication.update({
            where: { id: applicationId },
            data: { version: increment },
            select: { id: true },
          })
          const saved = await tx.instructorApplicationEvidence.findUniqueOrThrow({
            where: { id },
            select: fileSelect,
          })
          if (signal.aborted) throw unavailable()
          return publicFile(saved, false)
        })
      } catch (error) {
        await discard(id).catch(() => {
          console.warn('evidence_cleanup_pending')
        })
        throw error
      }
    },
    async remove(actor: Actor, applicationId: string, id: string, expectedVersion: number) {
      await transaction(db, async (tx) => {
        const app = await locked(tx, actor, applicationId)
        const prior = await tx.instructorApplicationEvidence.findFirst({
          where: { id, applicationId },
          select: { status: true },
        })
        if (!prior) throw missing()
        draft(app, expectedVersion, clock())
        if (prior.status !== 'AVAILABLE') throw conflict()
        await tx.instructorApplicationEvidence.update({
          where: { id },
          data: { status: 'DELETING', cleanupAfter: new Date(clock()) },
          select: { id: true },
        })
        await tx.instructorApplication.update({
          where: { id: applicationId },
          data: { version: increment },
          select: { id: true },
        })
      })
      await purge(db, storage, id, clock()).catch(() => {
        console.warn('evidence_cleanup_pending')
      })
    },
  }
}
