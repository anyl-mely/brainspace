import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { AppError } from '../../shared/app-error.js'
import type { AiService } from '../ai/index.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { compatible } from './embedding.js'
import { checkIndexSource } from './index-source.js'
import { lockIndexSession, lockSource, missing, roles, type Tx } from './library-db.js'
export type Snapshot = Awaited<ReturnType<typeof checkIndexSource>>['chunks']
type Revision = { documentId: string; expectedUpdatedAt: Date }
export const unavailable = () => new AppError(503, 'AI_UNAVAILABLE', 'AI generation unavailable.')
const stale = () => new AppError(409, 'SOURCE_CHANGED', 'Select the current document revision.')
export const enabled = (ai?: AiService) => !!ai && compatible(ai)

// Version 4 for the Shared AI contract. Every replay starts with the same reservation.
export function batchKey(
  domain: 'flashcards/v1' | 'quiz-generation/v1',
  root: string,
  index: number,
) {
  const bytes = createHash('sha256')
    .update(domain + '/' + root + '/' + index)
    .digest()
    .subarray(0, 16)
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const s = bytes.toString('hex')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}

export async function inspect(
  tx: Tx,
  actor: AuthIdentity,
  source: Revision,
  from?: Date,
  expected?: Snapshot,
) {
  await lockIndexSession(tx, actor)
  const updatedAt = await lockSource(tx, actor.id, source.documentId)
  if (+updatedAt !== +source.expectedUpdatedAt) throw stale()
  const doc = await tx.document.findFirst({
    where: { id: source.documentId, ownerId: actor.id },
    select: { title: true, createdAt: true },
  })
  if (!doc) throw missing()
  if (from && doc.createdAt < from) throw unavailable()
  const { chunks } = await checkIndexSource(tx, actor.id, source.documentId, {
    stage: 'retrieve',
    expected,
  })
  await requireRole(tx, actor, roles)
  return { title: doc.title, chunks }
}

// A stateless, domain-separated receipt for the source snapshot. Edited content is
// always untrusted. Neither the receipt nor preview excerpts are persisted.
type Domain = 'flashcard-source/v1' | 'quiz-source/v1'
export function receipt(
  domain: Domain,
  secret: string,
  owner: string,
  source: Revision,
  chunks: Snapshot,
) {
  return createHmac('sha256', secret)
    .update(
      JSON.stringify([
        domain,
        owner,
        source.documentId,
        source.expectedUpdatedAt,
        chunks.map((c) => c.id),
      ]),
    )
    .digest()
}
export async function confirmSource(
  domain: Domain,
  tx: Tx,
  actor: AuthIdentity,
  source: Revision & { proof: string },
  secret: string,
  from?: Date,
) {
  const { chunks } = await inspect(tx, actor, source, from)
  if (
    !timingSafeEqual(
      receipt(domain, secret, actor.id, source, chunks),
      Buffer.from(source.proof, 'hex'),
    )
  )
    throw stale()
}

// Spread each batch over a different interval of the ordered document. Short
// documents share chunks between batches. No query embedding is needed.
export function sample(chunks: Snapshot, index: number, total: number) {
  const n = Math.min(4, chunks.length)
  const sources = new Map<string, Snapshot[number]>()
  for (let i = 0; i < n; i++) {
    const at = Math.floor(((i + (index + 0.5) / total) * chunks.length) / n)
    sources.set('S' + (at + 1), chunks[at]!)
  }
  return sources
}
