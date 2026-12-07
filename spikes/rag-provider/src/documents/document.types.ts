export type DocumentType = 'pdf' | 'txt'

export interface DocumentSegment {
  page: number | null
  text: string
}

export interface ExtractedDocument {
  fileName: string
  type: DocumentType
  totalPages: number | null
  segments: DocumentSegment[]
  emptyPages: number[]
}
