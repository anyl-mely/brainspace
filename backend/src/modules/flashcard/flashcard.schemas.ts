import { z } from 'zod'
import { normalizeLabel } from '../learning-path/learning-path.schemas.js'
import { idSchema, tagQuery } from '../library/library.schemas.js'

const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .refine((s) => !/[\0\p{Cs}]/u.test(s))
const key = z.uuidv4().toLowerCase()
const revision = z.iso.datetime({ precision: 3 }).transform((s) => new Date(s))
const title = text(150)
const cardFields = z.strictObject({
  front: text(500),
  back: text(2000),
  topicId: idSchema.optional(),
  topicLabel: z.string().transform(normalizeLabel).pipe(text(150)).optional(),
})
const editable = cardFields.refine((c) => !!c.topicId !== !!c.topicLabel)
export const addCard = cardFields
  .extend({ requestKey: key })
  .refine((c) => !!c.topicId !== !!c.topicLabel)
export const editCard = cardFields
  .partial()
  .extend({ expectedUpdatedAt: revision })
  .refine((c) => !!(c.front || c.back || c.topicId || c.topicLabel) && !(c.topicId && c.topicLabel))
export const editDeck = z.strictObject({ title, expectedUpdatedAt: revision })
export const listDecks = tagQuery.extend({ receiptId: idSchema.optional() })
export const listCards = listDecks.omit({ search: true })
export const dueQuery = tagQuery.pick({ page: true, limit: true })
export const reviewCard = z.strictObject({
  rating: z.enum(['AGAIN', 'HARD', 'GOOD', 'EASY']),
  requestKey: key,
  expectedUpdatedAt: revision,
  repeatOfReviewId: idSchema.optional(),
})
export type DueQuery = z.output<typeof dueQuery>
export type ReviewCard = z.output<typeof reviewCard>
export const reviewStatus = z.strictObject({
  flashcardId: idSchema,
  requestKey: key,
  expectedUpdatedAt: revision,
})
export type ReviewStatus = z.output<typeof reviewStatus>
export const generateDraft = z.strictObject({
  documentId: idSchema,
  expectedUpdatedAt: revision,
  requestKey: key,
  count: z.int().min(1).max(50),
  confirmProviderTransfer: z.literal(true),
})
export const frontKey = (s: string) => normalizeLabel(s).toLowerCase()
const common = { title, requestKey: key }
export const createDeck = z.discriminatedUnion('mode', [
  z.strictObject({
    ...common,
    mode: z.literal('manual'),
    documentId: idSchema.optional(),
    cards: z.array(editable).max(50).default([]),
  }),
  z.strictObject({
    ...common,
    mode: z.literal('ai'),
    documentId: idSchema,
    expectedUpdatedAt: revision,
    proof: z.string().regex(/^[a-f0-9]{64}$/),
    cards: z
      .array(editable)
      .min(1)
      .max(50)
      .refine((rows) => new Set(rows.map((c) => frontKey(c.front))).size === rows.length),
  }),
])
export type CreateDeck = z.output<typeof createDeck>
export type GenerateDraft = z.output<typeof generateDraft>
export type ListDecks = z.output<typeof listDecks>
export type ListCards = z.output<typeof listCards>
export type EditDeck = z.output<typeof editDeck>
export type EditCard = z.output<typeof editCard>
export type AddCard = z.output<typeof addCard>
