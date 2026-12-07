import { extname } from 'node:path'

import { PDFParse } from 'pdf-parse'

import { DocumentError } from './document-error.js'

import type { DocumentType, ExtractedDocument } from './document.types.js'

export const MAX_FILE_BYTES = 10 * 1024 * 1024

export const MAX_PDF_PAGES = 100

function normalizeText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim()
}

function detectDocumentType(fileName: string): DocumentType {
  const extension = extname(fileName).toLowerCase()

  if (extension === '.pdf') {
    return 'pdf'
  }

  if (extension === '.txt') {
    return 'txt'
  }

  throw new DocumentError('UNSUPPORTED_FILE_TYPE', 'Only PDF and TXT documents are supported.')
}

function hasPdfSignature(data: Uint8Array): boolean {
  return Buffer.from(data.subarray(0, 5)).toString('ascii') === '%PDF-'
}

function extractTxt(fileName: string, data: Uint8Array): ExtractedDocument {
  let text: string

  try {
    const decoder = new TextDecoder('utf-8', {
      fatal: true,
    })

    text = normalizeText(decoder.decode(data))
  } catch {
    throw new DocumentError('INVALID_TEXT_ENCODING', 'TXT documents must use valid UTF-8 encoding.')
  }

  if (hasPdfSignature(data) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(text)) {
    throw new DocumentError(
      'INVALID_TEXT_CONTENT',
      'The TXT document contains unsupported content.',
    )
  }

  if (!text) {
    throw new DocumentError('EMPTY_DOCUMENT', 'The TXT document is empty.')
  }

  return {
    fileName,
    type: 'txt',
    totalPages: null,
    segments: [
      {
        page: null,
        text,
      },
    ],
    emptyPages: [],
  }
}

async function extractPdf(fileName: string, data: Uint8Array): Promise<ExtractedDocument> {
  if (!hasPdfSignature(data)) {
    throw new DocumentError(
      'INVALID_PDF_SIGNATURE',
      'The document does not have a valid PDF header.',
    )
  }

  try {
    const parser = new PDFParse({
      data: Uint8Array.from(data),
    })

    try {
      const info = await parser.getInfo()

      if (info.total > MAX_PDF_PAGES) {
        throw new DocumentError(
          'PDF_PAGE_LIMIT_EXCEEDED',
          `PDF documents must not exceed ${MAX_PDF_PAGES} pages.`,
        )
      }

      const result = await parser.getText()

      const pages = result.pages.map((page) => ({
        page: page.num,
        text: normalizeText(page.text),
      }))

      const segments = pages.filter((page) => page.text.length > 0)

      const emptyPages = pages.filter((page) => page.text.length === 0).map((page) => page.page)

      if (segments.length === 0) {
        throw new DocumentError(
          'PDF_NO_TEXT',
          'No extractable text was found. Scanned PDFs require OCR, which is not supported.',
        )
      }

      return {
        fileName,
        type: 'pdf',
        totalPages: info.total,
        segments,
        emptyPages,
      }
    } finally {
      await parser.destroy()
    }
  } catch (error) {
    if (error instanceof DocumentError) {
      throw error
    }

    throw new DocumentError('PDF_PARSE_FAILED', 'The PDF document could not be parsed.')
  }
}

export async function extractDocument(
  fileName: string,
  data: Uint8Array,
): Promise<ExtractedDocument> {
  const type = detectDocumentType(fileName)

  if (data.byteLength === 0) {
    throw new DocumentError('EMPTY_DOCUMENT', 'The document is empty.')
  }

  if (data.byteLength > MAX_FILE_BYTES) {
    throw new DocumentError('FILE_TOO_LARGE', 'Documents must not exceed 10 MiB.')
  }

  if (type === 'txt') {
    return extractTxt(fileName, data)
  }

  return extractPdf(fileName, data)
}
