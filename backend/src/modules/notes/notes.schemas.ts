import { z } from 'zod'

export const markdownBytes = 32 * 1024
export const noteId = z.uuid().toLowerCase()

const pageNumber = (max: number, fallback: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .transform(Number)
    .pipe(z.int().max(max))
    .default(fallback)

export const notesQuery = z.strictObject({
  page: pageNumber(100000, 1),
  limit: pageNumber(100, 20),
})

// JSON escapes can contain unpaired surrogates or NUL even in a valid UTF-8 request.
const validText = (value: string) => !value.includes('\0') && !/\p{Cs}/u.test(value)
export const createNote = z.strictObject({
  title: z
    .string()
    .trim()
    .min(1)
    .refine(validText)
    .refine((value) => Array.from(value).length <= 150),
  markdown: z
    .string()
    .refine(validText)
    .refine((value) => Buffer.byteLength(value, 'utf8') <= markdownBytes),
  documentId: noteId.nullable().optional(),
})
export const patchNote = createNote.partial().refine((value) => Object.keys(value).length > 0)

export type NotesQuery = z.infer<typeof notesQuery>
export type CreateNote = z.infer<typeof createNote>
export type PatchNote = z.infer<typeof patchNote>
