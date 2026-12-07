export type DocumentErrorCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'EMPTY_DOCUMENT'
  | 'INVALID_PDF_SIGNATURE'
  | 'INVALID_TEXT_ENCODING'
  | 'INVALID_TEXT_CONTENT'
  | 'PDF_PAGE_LIMIT_EXCEEDED'
  | 'PDF_NO_TEXT'
  | 'PDF_PARSE_FAILED'

export class DocumentError extends Error {
  constructor(
    public readonly code: DocumentErrorCode,
    message: string,
  ) {
    super(message)

    this.name = 'DocumentError'
  }
}
