import { z } from 'zod'
import { idSchema, metadata, tagQuery } from '../library/library.schemas.js'

export const rename = metadata.pick({ title: true })
export const create = rename.extend({ documentId: idSchema })
export const conversations = tagQuery
  .omit({ sort: true })
  .extend({ sort: z.literal('updatedAt:desc').optional() })
export const history = tagQuery
  .pick({ page: true, limit: true })
  .extend({
    before: idSchema.optional(),
  })
  .refine((q) => !q.before || q.page === 1)
export const source = z.strictObject({
  id: idSchema,
  messageId: idSchema,
  position: z
    .string()
    .regex(/^[1-3]$/)
    .transform(Number),
})
export const ask = z.strictObject({
  question: z.string().trim().min(1).max(1000),
  requestKey: z.uuidv4().toLowerCase(),
  confirmProviderTransfer: z.literal(true),
})

export type ConversationQuery = z.output<typeof conversations>
export type HistoryQuery = z.output<typeof history>
export type Create = z.output<typeof create>
export type Ask = z.output<typeof ask>
