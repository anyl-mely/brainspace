import { z } from 'zod'

export const idSchema = z.uuid().toLowerCase()
export const retryRequest = z.strictObject({}).optional()
export const indexRequest = z.strictObject({
  confirmProviderTransfer: z.literal(true),
  expectedUpdatedAt: z.iso.datetime({ precision: 3 }).transform((v) => new Date(v)),
})
const title = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .refine((v) => !v.includes('\0') && !/\p{Cs}/u.test(v))
const tagIds = z
  .array(idSchema)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length)
export const metadata = z.strictObject({ title, tagIds: tagIds.optional() })
const nonempty = (v: object) => Object.keys(v).length > 0
export const documentPatch = metadata.partial().refine(nonempty)
export function normalizeName(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}
export const tagBody = z.strictObject({ name: z.string().transform(normalizeName).pipe(title) })
export const grantBody = z.strictObject({ grant: z.string().regex(/^\d{13}\.[\da-f]{64}$/) })
const positive = (max: number, fallback: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.int().max(max))
    .default(fallback)
const filters = {
  page: positive(100000, 1),
  limit: positive(100, 20),
  search: z
    .string()
    .trim()
    .max(150)
    .refine((v) => !v.includes('\0'))
    .optional(),
  sort: z.literal('createdAt:desc').optional(),
}
export const tagQuery = z.strictObject(filters)
export const documentQuery = z.strictObject({
  ...filters,
  tagId: idSchema.optional(),
  type: z.enum(['pdf', 'txt']).optional(),
  status: z.enum(['UPLOADED', 'PROCESSING', 'READY', 'FAILED']).optional(),
})
export type DocumentQuery = z.infer<typeof documentQuery>
export type TagQuery = z.infer<typeof tagQuery>
export type Metadata = z.infer<typeof metadata>
export type DocumentPatch = z.infer<typeof documentPatch>
