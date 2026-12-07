import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'

import {
  extractDocument,
  MAX_FILE_BYTES,
  MAX_PDF_PAGES,
} from '../src/documents/extract-document.js'

async function createTestPdf(pages: string[]): Promise<Uint8Array> {
  const document = await PDFDocument.create()

  const font = await document.embedFont(StandardFonts.Helvetica)

  for (const text of pages) {
    const page = document.addPage([595, 842])

    if (text) {
      page.drawText(text, {
        x: 50,
        y: 750,
        font,
        size: 12,
      })
    }
  }

  return document.save()
}

describe('Document extraction', () => {
  it('extracts valid UTF-8 text and preserves Vietnamese characters', async () => {
    const result = await extractDocument(
      'notes.txt',
      Buffer.from('\uFEFFReact giúp xây dựng giao diện.\r\nState.'),
    )

    expect(result.type).toBe('txt')
    expect(result.totalPages).toBeNull()

    expect(result.segments).toEqual([
      {
        page: null,
        text: 'React giúp xây dựng giao diện.\nState.',
      },
    ])
  })

  it.each(['', ' \r\n\t '])('rejects empty TXT documents', async (text) => {
    await expect(extractDocument('empty.txt', Buffer.from(text))).rejects.toMatchObject({
      code: 'EMPTY_DOCUMENT',
    })
  })

  it('rejects invalid UTF-8 encoding', async () => {
    await expect(
      extractDocument('invalid.txt', Uint8Array.from([0xff, 0xfe, 0xff])),
    ).rejects.toMatchObject({
      code: 'INVALID_TEXT_ENCODING',
    })
  })

  it('rejects binary control characters in TXT', async () => {
    await expect(
      extractDocument('binary.txt', Buffer.from('React\u0000State')),
    ).rejects.toMatchObject({
      code: 'INVALID_TEXT_CONTENT',
    })
  })

  it('rejects unsupported file types', async () => {
    await expect(extractDocument('document.docx', Buffer.from('React'))).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE_TYPE',
    })
  })

  it('rejects files above the size limit', async () => {
    const data = new Uint8Array(MAX_FILE_BYTES + 1)

    await expect(extractDocument('large.txt', data)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    })
  })

  it('rejects a TXT file disguised as PDF', async () => {
    await expect(
      extractDocument('fake.pdf', Buffer.from('Not a PDF document.')),
    ).rejects.toMatchObject({
      code: 'INVALID_PDF_SIGNATURE',
    })
  })

  it('rejects a corrupted PDF', async () => {
    await expect(
      extractDocument('broken.pdf', Buffer.from('%PDF-1.7\nInvalid data')),
    ).rejects.toMatchObject({
      code: 'PDF_PARSE_FAILED',
    })
  })

  it('extracts PDF text with original page numbers', async () => {
    const data = await createTestPdf([
      'React components and props.',
      '',
      'The useEffect hook synchronizes external systems.',
    ])

    const result = await extractDocument('react.pdf', data)

    expect(result.type).toBe('pdf')
    expect(result.totalPages).toBe(3)

    expect(result.segments.map((segment) => segment.page)).toEqual([1, 3])

    expect(result.emptyPages).toEqual([2])

    expect(result.segments[0]?.text).toContain('React components and props.')

    expect(result.segments[1]?.text).toContain('useEffect')
  })

  it('rejects a PDF without extractable text', async () => {
    const data = await createTestPdf([''])

    await expect(extractDocument('no-text.pdf', data)).rejects.toMatchObject({
      code: 'PDF_NO_TEXT',
    })
  })

  it('rejects PDFs above the page limit', async () => {
    const data = await createTestPdf(Array.from({ length: MAX_PDF_PAGES + 1 }, () => ''))

    await expect(extractDocument('large.pdf', data)).rejects.toMatchObject({
      code: 'PDF_PAGE_LIMIT_EXCEEDED',
    })
  })
})
