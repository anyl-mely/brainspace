import { describe, expect, it } from 'vitest'
import { chunkDocument } from '../src/modules/library/chunk-document.js'
import { extractDocument, MAX_BYTES, MAX_TEXT } from '../src/modules/library/document-text.js'
import { testPdf } from './pdf-fixture.js'

const id = '10000000-0000-4000-8000-000000000001'
const txt = (content: string | Buffer) => extractDocument('text/plain', Buffer.from(content))
const pdf = (bytes: Buffer) => extractDocument('application/pdf', bytes)
const chunk = (text: string) => chunkDocument(id, [{ text, page: null }]).chunks

describe('private document extraction', () => {
  it('normalizes BOM, CRLF and CR while preserving Vietnamese, tabs and UTF-16', async () => {
    expect(await txt('\uFEFF Tài liệu\r\nDòng\t2\r😀 ')).toEqual([
      { page: null, text: 'Tài liệu\nDòng\t2\n😀' },
    ])
    expect((await txt('😀'.repeat(MAX_TEXT / 2)))[0]?.text.length).toBe(MAX_TEXT)
  })
  it('rejects invalid UTF-8, empty, controls, fake PDF, unsupported MIME and excessive input', async () => {
    for (const [input, code] of [
      [Buffer.from([0xff]), 'INVALID_TEXT_ENCODING'],
      ['', 'EMPTY_DOCUMENT'],
      ['\n\t ', 'EMPTY_DOCUMENT'],
      ['\vhello', 'INVALID_TEXT_CONTENT'],
      ['a\u0080', 'INVALID_TEXT_CONTENT'],
      ['%PDF-1.7', 'INVALID_TEXT_CONTENT'],
      ['😀'.repeat(MAX_TEXT / 2) + 'x', 'TEXT_LIMIT_EXCEEDED'],
      [Buffer.alloc(MAX_BYTES + 1), 'FILE_TOO_LARGE'],
    ] as const)
      await expect(txt(input)).rejects.toMatchObject({ code })
    await expect(extractDocument('image/png', Buffer.from('abc'))).rejects.toMatchObject({
      code: 'UNSUPPORTED_MEDIA_TYPE',
    })
  })
  it('preserves real page numbers across blank pages and stores only extracted text', async () => {
    const segments = await pdf(testPdf(['First page', '', 'Third page']))
    expect(segments).toEqual([
      { page: 1, text: 'First page' },
      { page: 3, text: 'Third page' },
    ])
    const result = chunkDocument(id, segments)
    expect(result.extractedText).toBe('First page\n\nThird page')
    expect(result.chunks).toMatchObject([
      { pageStart: 1, pageEnd: 1, segmentIndex: 0, chunkIndex: 0, startOffset: 0, endOffset: 10 },
      { pageStart: 3, pageEnd: 3, segmentIndex: 1, chunkIndex: 1, startOffset: 0, endOffset: 10 },
    ])
  }, 20000)
  it('detects scans including a 100-page file and rejects page 101', async () => {
    await expect(pdf(testPdf([null]))).rejects.toMatchObject({ code: 'UNSUPPORTED_SCANNED_PDF' })
    await expect(pdf(testPdf(Array(100).fill('')))).rejects.toMatchObject({
      code: 'UNSUPPORTED_SCANNED_PDF',
    })
    await expect(pdf(testPdf(Array(101).fill('')))).rejects.toMatchObject({ code: 'INVALID_PDF' })
  }, 30000)
  it('normalizes corruption and password errors, bounds output including separators', async () => {
    await expect(pdf(Buffer.from('%PDF-1.7\nxref\nstartxref\n9\n%%EOF'))).rejects.toMatchObject({
      code: 'INVALID_PDF',
    })
    await expect(pdf(testPdf(['Protected'], true))).rejects.toMatchObject({ code: 'INVALID_PDF' })
    await expect(pdf(testPdf(['a'.repeat(50000), 'b'.repeat(49999)]))).rejects.toMatchObject({
      code: 'TEXT_LIMIT_EXCEEDED',
    })
  }, 30000)
})

describe('word-aware-char-v1', () => {
  it('respects word boundaries and overlaps complete words when possible', () => {
    const text = 'alpha '.repeat(69) + 'boundary end'
    const [first, second] = chunk(text)
    expect(first!.content).toBe('alpha '.repeat(69).trim())
    expect(second!.content).toBe('alpha '.repeat(13) + 'boundary end')
    expect(first!.endOffset - second!.startOffset).toBeLessThanOrEqual(80)
  })
  it('counts Unicode code points, slices segment-local UTF-16 and bounds provider bytes', () => {
    const text = '😀'.repeat(900)
    const chunks = chunk(text)
    expect(chunks).toHaveLength(3)
    expect(chunks[0]).toMatchObject({
      startOffset: 0,
      endOffset: 840,
      pageStart: null,
      pageEnd: null,
    })
    expect(chunks[1]?.startOffset).toBe(680)
    expect(Buffer.byteLength(chunks[0]!.content)).toBe(1680)
    for (const c of chunks) {
      expect(Array.from(c.content).length).toBeLessThanOrEqual(420)
      expect(Buffer.byteLength(c.content)).toBeLessThanOrEqual(4096)
      expect(text.slice(c.startOffset, c.endOffset)).toBe(c.content)
    }
  })
  it('uses stable UUIDv8 identities scoped to source, position, page and content', () => {
    const chunks = chunk('x'.repeat(800))
    expect(chunks).toEqual(chunk('x'.repeat(800)))
    expect(chunks[0]!.id).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    )
    expect(chunks[0]!.id).not.toBe(chunks[1]!.id)
    const one = chunk('x')[0]!.id
    expect(one).not.toBe(chunk('y')[0]!.id)
    expect(one).not.toBe(chunkDocument(id, [{ text: 'x', page: 1 }]).chunks[0]!.id)
    expect(one).not.toBe(
      chunkDocument(id.slice(0, -1) + '2', [{ text: 'x', page: null }]).chunks[0]!.id,
    )
  })
  it('admits exactly 100 chunks, never truncates or accepts invalid segments', () => {
    expect(chunk('a'.repeat(420 + 99 * 340))).toHaveLength(100)
    expect(() => chunk('a'.repeat(421 + 99 * 340))).toThrow('CHUNK_LIMIT_EXCEEDED')
    expect(() => chunk('a'.repeat(MAX_TEXT + 1))).toThrow('TEXT_LIMIT_EXCEEDED')
    expect(() => chunkDocument('', [{ page: null, text: 'x' }])).toThrow()
    expect(() => chunkDocument(id, [])).toThrow()
    expect(() => chunkDocument(id, [{ page: 0, text: 'x' }])).toThrow()
    expect(() =>
      chunkDocument(id, [
        { page: 2, text: 'x' },
        { page: 2, text: 'y' },
      ]),
    ).toThrow()
    expect(() => chunk('\ud800')).toThrow()
    expect(() => chunk('  ')).toThrow()
  })
})
