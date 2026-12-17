import type { z } from 'zod'
import type { Database } from '../../database/client.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { AppError } from '../../shared/app-error.js'
import { applyAccountChange } from '../account/account.service.js'
import type { AuthIdentity } from '../auth/auth.middleware.js'
import { requireRole } from '../auth/require-role.js'
import { lockIndexSession, pageArgs, searchTitle, type Tx } from '../library/library-db.js'
import {
  applicationId,
  conflict,
  day,
  missing,
  retention,
  type createInput,
  type patchInput,
  type decisionInput,
  type pageInput,
  type queueInput,
} from './schemas.js'

const summary = {
  id: true,
  applicantName: true,
  expertise: true,
  version: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  submittedAt: true,
  withdrawnAt: true,
  reviewedAt: true,
} as const
const current = { select: { role: true, status: true } } as const
export const fileSelect = {
  id: true,
  status: true,
  mimeType: true,
  evidenceType: true,
  sizeBytes: true,
  createdAt: true,
} as const
const detailSelect = {
  ...summary,
  education: true,
  institution: true,
  experience: true,
  motivation: true,
  reviewReason: true,
  consentAt: true,
  evidence: {
    where: { status: { in: ['UPLOADING', 'AVAILABLE'] } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: fileSelect,
  },
} satisfies Prisma.InstructorApplicationSelect
export type Actor = AuthIdentity
export const scope = (actor: Actor) =>
  actor.role === 'ADMIN' ? { submittedAt: { not: null } } : { applicantId: actor.id }
type Dates = { reviewedAt: Date | null; withdrawnAt: Date | null }
export function expired(row: Dates, now: number) {
  const ended = row.reviewedAt ?? row.withdrawnAt
  return !!ended && ended.getTime() + retention <= now
}
type FileRow = Prisma.InstructorApplicationEvidenceGetPayload<{ select: typeof fileSelect }>
export function publicFile(row: FileRow, expired: boolean) {
  const { id, status, mimeType, sizeBytes, evidenceType, createdAt } = row
  if (expired || status === 'DELETED' || status === 'DELETING')
    return { id, state: 'REMOVED' as const }
  return {
    id,
    state: status === 'AVAILABLE' ? ('READY' as const) : ('PROCESSING' as const),
    mimeType,
    sizeBytes,
    evidenceType,
    createdAt,
  }
}
async function detail(tx: Tx, actor: Actor, id: string, now: number) {
  const row = await tx.instructorApplication.findFirst({
    where: { id, ...scope(actor) },
    select: {
      ...detailSelect,
      ...(actor.role === 'ADMIN' ? { applicant: current, reviewerId: true } : {}),
    },
  })
  if (!row) throw missing()
  const overdue = expired(row, now)
  return {
    ...row,
    evidenceExpired: overdue,
    evidence: overdue ? [] : row.evidence.map((r) => publicFile(r, false)),
  }
}
export async function guard(tx: Tx, actor: Actor) {
  await lockIndexSession(tx, actor)
  await requireRole(tx, actor, [actor.role])
}
export async function transaction<T>(
  db: Database,
  fn: (tx: Tx) => Promise<T>,
  isolationLevel: 'ReadCommitted' | 'RepeatableRead' = 'ReadCommitted',
) {
  try {
    return await db.$transaction(fn, { isolationLevel })
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error.code === 'P2034' || error.code === 'P2002')
    )
      throw conflict()
    throw error
  }
}
async function lockOwner(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM users WHERE id=${id}::uuid FOR NO KEY UPDATE`
}
// All writers take the applicant lock before the application. Recheck the session
// after any lock wait. Admin queries are restricted to previously submitted rows.
export async function locked(tx: Tx, actor: Actor, id: string) {
  const where = { id, ...scope(actor) }
  const target = await tx.instructorApplication.findFirst({ where, select: { applicantId: true } })
  if (!target) throw missing()
  await lockOwner(tx, target.applicantId)
  await tx.$queryRaw`SELECT id FROM instructor_applications WHERE id=${id}::uuid FOR UPDATE`
  await guard(tx, actor)
  const row = await tx.instructorApplication.findFirst({
    where,
    select: {
      ...summary,
      applicantId: true,
      reviewReason: true,
      reviewerId: true,
      applicant: { select: { ...current.select, id: true, emailVerifiedAt: true } },
    },
  })
  if (!row) throw missing()
  return row
}
export function draft(
  row: { version: number; status: string; updatedAt: Date },
  version: number,
  now: number,
) {
  if (
    row.status !== 'DRAFT' ||
    version !== row.version ||
    row.updatedAt.getTime() + retention <= now
  )
    throw conflict()
}
export const increment = { increment: 1 }
export function createApplicationService(db: Database, clock = Date.now) {
  const read = (tx: Tx, actor: Actor, id: string) => detail(tx, actor, id, clock())
  return {
    list(actor: Actor, input: z.output<typeof pageInput> | z.output<typeof queueInput>) {
      return transaction(
        db,
        async (tx) => {
          await guard(tx, actor)
          const admin = actor.role === 'ADMIN'
          const q = 'search' in input && input.search ? searchTitle(input.search) : null
          const where: Prisma.InstructorApplicationWhereInput = {
            ...scope(actor),
            ...(input.status !== 'ALL' ? { status: input.status } : {}),
            ...(q ? { OR: [{ applicantName: q }, { expertise: q }] } : {}),
          }
          const items = await tx.instructorApplication.findMany({
            where,
            select: { ...summary, ...(admin ? { applicant: current } : {}) },
            orderBy: [admin ? { submittedAt: 'desc' } : { createdAt: 'desc' }, { id: 'desc' }],
            ...pageArgs(input),
          })
          const total = await tx.instructorApplication.count({ where })
          return { items, pagination: { page: input.page, limit: input.limit, total } }
        },
        'RepeatableRead',
      )
    },
    get(actor: Actor, id: string) {
      return transaction(
        db,
        async (tx) => {
          await guard(tx, actor)
          return read(tx, actor, id)
        },
        'RepeatableRead',
      )
    },
    create(actor: Actor, { requestKey, ...input }: z.output<typeof createInput>) {
      return transaction(db, async (tx) => {
        const applicantId = actor.id,
          id = applicationId(applicantId, requestKey)
        await lockOwner(tx, applicantId)
        await guard(tx, actor)
        if (
          await tx.instructorApplication.findFirst({
            where: { applicantId, id },
            select: { id: true },
          })
        )
          return read(tx, actor, id)
        if (
          await tx.instructorApplication.count({
            where: { applicantId, status: { in: ['DRAFT', 'PENDING'] } },
          })
        )
          throw conflict()
        if (
          (await tx.instructorApplication.count({
            where: { applicantId, createdAt: { gt: new Date(clock() - day) } },
          })) >= 3
        )
          throw new AppError(429, 'APPLICATION_LIMIT', 'Application limit reached.')
        await tx.instructorApplication.create({
          data: { id, applicantId, ...input },
          select: { id: true },
        })
        return read(tx, actor, id)
      })
    },
    edit(actor: Actor, id: string, { expectedVersion, ...fields }: z.output<typeof patchInput>) {
      return transaction(db, async (tx) => {
        const row = await locked(tx, actor, id)
        draft(row, expectedVersion, clock())
        await tx.instructorApplication.update({
          where: { id },
          data: {
            ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
            version: increment,
          },
          select: { id: true },
        })
        return read(tx, actor, id)
      })
    },
    transition(actor: Actor, id: string, expectedVersion: number, status: 'PENDING' | 'WITHDRAWN') {
      return transaction(db, async (tx) => {
        const row = await locked(tx, actor, id)
        if (row.status === status && row.version === expectedVersion + 1) return read(tx, actor, id)
        const now = new Date(clock())
        if (row.status !== 'PENDING' || status !== 'WITHDRAWN') draft(row, expectedVersion, +now)
        if (row.version !== expectedVersion) throw conflict()
        if (status === 'PENDING') {
          const files = await tx.instructorApplicationEvidence.findMany({
            where: { applicationId: id, status: { in: ['UPLOADING', 'AVAILABLE'] } },
            select: { sizeBytes: true, status: true },
          })
          if (!files.length || files.length > 3 || files.some((f) => f.status !== 'AVAILABLE'))
            throw conflict()
        }
        await tx.instructorApplication.update({
          where: { id },
          data: {
            status,
            version: increment,
            ...(status === 'PENDING'
              ? { submittedAt: now, consentAt: now, consentVersion: 'IA-1' }
              : { withdrawnAt: now }),
          },
          select: { id: true },
        })
        return read(tx, actor, id)
      })
    },
    decide(
      actor: Actor,
      id: string,
      { expectedVersion, decision, reason }: z.output<typeof decisionInput>,
    ) {
      return transaction(db, async (tx) => {
        const row = await locked(tx, actor, id)
        const target = row.applicant
        const approve = decision === 'APPROVE'
        const status = approve ? 'APPROVED' : 'REJECTED'
        if (actor.id === target.id)
          throw new AppError(403, 'FORBIDDEN', 'Self review is forbidden.')
        if (
          row.status === status &&
          row.version === expectedVersion + 1 &&
          row.reviewerId === actor.id &&
          row.reviewReason === reason
        )
          return read(tx, actor, id)
        if (
          row.status !== 'PENDING' ||
          row.version !== expectedVersion ||
          target.role !== 'STUDENT'
        )
          throw conflict()
        let approvedAuditLogId: string | null = null
        if (approve) {
          if (target.status !== 'ACTIVE' || !target.emailVerifiedAt) throw conflict()
          approvedAuditLogId = (await applyAccountChange(tx, actor, target, 'INSTRUCTOR', 'ACTIVE'))
            .auditId
          if (!approvedAuditLogId) throw conflict()
        }
        await tx.instructorApplication.update({
          where: { id },
          data: {
            version: increment,
            status,
            reviewerId: actor.id,
            reviewedAt: new Date(clock()),
            reviewReason: reason,
            approvedAuditLogId,
          },
          select: { id: true },
        })
        await requireRole(tx, actor, ['ADMIN'])
        return read(tx, actor, id)
      })
    },
  }
}
