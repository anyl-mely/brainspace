import { z } from 'zod'
import { receiptUuid } from '../../shared/receipt.js'
import { AppError } from '../../shared/app-error.js'

export const uuid = z.uuid().toLowerCase()
const key = z.uuidv4().toLowerCase()
const text = (max: number, min = 1) =>
  z
    .string()
    .refine((s) => !/[^\P{Cc}\t\r\n]|[\p{Cf}\p{Cs}]/u.test(s))
    .trim()
    .min(min)
    .max(max)
const fields = z.strictObject({
  applicantName: text(100),
  education: text(500),
  institution: text(200, 0),
  expertise: text(300),
  experience: text(2000, 0),
  motivation: text(2000),
})
const expectedVersion = z.int().positive().max(2147483646)
export const createInput = fields.extend({
  requestKey: key,
  institution: fields.shape.institution.default(''),
  experience: fields.shape.experience.default(''),
})
export const patchInput = fields
  .partial()
  .extend({ expectedVersion })
  .refine((d) => Object.keys(d).length > 1)
export const submitInput = z.strictObject({ expectedVersion, confirmSubmission: z.literal(true) })
export const withdrawInput = z.strictObject({ expectedVersion, confirmWithdrawal: z.literal(true) })
export const decisionInput = z.strictObject({
  expectedVersion,
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: text(1000),
})
export const fileFields = z.strictObject({
  requestKey: key,
  evidenceType: z.enum(['CERTIFICATE', 'DEGREE', 'OTHER']),
  expectedVersion: z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(expectedVersion),
})
export const removeInput = fileFields.pick({ expectedVersion: true })
const pageNumber = (max: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.int().max(max))
export const pageInput = z.strictObject({
  status: z.enum(['ALL', 'DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']).default('ALL'),
  page: pageNumber(100000).default(1),
  limit: pageNumber(100).default(20),
})
export const queueInput = pageInput.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'ALL']).default('PENDING'),
  search: text(100).optional(),
})
export const applicationId = (owner: string, requestKey: string) =>
  receiptUuid(['instructor-application/v1', owner, requestKey])
export const evidenceId = (owner: string, application: string, requestKey: string) =>
  receiptUuid(['instructor-evidence/v1', owner, application, requestKey])
export const objectKey = (application: string, id: string) =>
  'instructor-evidence/' + application + '/' + id
export const conflict = () => new AppError(409, 'CONFLICT', 'Application state has changed.')
export const missing = () => new AppError(404, 'NOT_FOUND', 'Resource not found.')
export const unavailable = () =>
  new AppError(503, 'STORAGE_UNAVAILABLE', 'Evidence temporarily unavailable.')
export const fileLimit = 5 * 1024 * 1024
export const day = 86400000
export const retention = 30 * day
