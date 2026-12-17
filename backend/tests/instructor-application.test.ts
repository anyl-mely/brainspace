import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import type { Request } from 'express'
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'
import { testPdf } from './pdf-fixture.js'
import {
  createInput,
  patchInput,
  decisionInput,
  withdrawInput,
  submitInput,
  fileLimit,
  applicationId,
  evidenceId,
} from '../src/modules/instructor-application/schemas.js'
import { validateEvidence, uploadInput } from '../src/modules/instructor-application/upload.js'
const key = '10000000-0000-4000-8000-000000000002'
const owner = '10000000-0000-4000-8000-000000000001'
const form = {
  requestKey: key,
  applicantName: 'Test',
  education: ' Test ',
  expertise: 'Logic',
  motivation: 'Math',
}
it('AUTH-07 validates strict boundaries, keys, version, consent and decisions', () => {
  expect(createInput.parse(form).education).toBe('Test')
  for (const [name, max] of Object.entries({
    applicantName: 100,
    education: 500,
    expertise: 300,
    motivation: 2000,
    institution: 200,
    experience: 2000,
  })) {
    expect(createInput.safeParse({ ...form, [name]: 'ế'.repeat(max) }).success).toBe(true)
    expect(createInput.safeParse({ ...form, [name]: 'a'.repeat(max + 1) }).success).toBe(false)
  }
  for (const bad of [
    { requestKey: owner.replace('-4000', '-1000') },
    { role: 'INSTRUCTOR' },
    { applicantId: randomUUID() },
    { status: 'PENDING' },
    { education: ' ' },
    { expertise: 'a\0b' },
    { motivation: '\ud800' },
    { applicantName: 'a\u202eb' },
  ])
    expect(createInput.safeParse({ ...form, ...bad }).success).toBe(false)
  for (const bad of [0, 1.5, '1', -1, Infinity])
    expect(patchInput.safeParse({ expectedVersion: bad, education: 'Math' }).success).toBe(false)
  for (const s of [patchInput, withdrawInput, submitInput])
    expect(s.safeParse({ expectedVersion: 1 }).success).toBe(false)
  for (const reason of ['  ', 'A'.repeat(1001), null])
    expect(
      decisionInput.safeParse({ expectedVersion: 1, decision: 'APPROVE', reason }).success,
    ).toBe(false)
  const app = applicationId(owner, key)
  expect(app).toBe('3ad1b94e-429e-86c5-804f-f6a09d531616')
  expect(evidenceId(owner, app, key)).toBe('952681e4-6a3b-856d-9fbf-69e0af421040')
})
it('accepts structural PDF including scanned pages, rejects encrypted, malformed or too many pages', async () => {
  for (const bytes of [testPdf(['TEST']), testPdf([null])])
    expect(await validateEvidence('TEST.pdf', 'application/pdf', bytes)).toEqual(bytes)
  for (const bytes of [
    testPdf(['TEST'], true),
    testPdf(Array(101).fill(null)),
    Buffer.from('%PDF-1.7'),
  ])
    await expect(validateEvidence('TEST.pdf', 'application/pdf', bytes)).rejects.toMatchObject({
      status: 400,
    })
})
it('strips metadata and preserves readable JPEG and PNG dimensions, rejects animation and unsafe filenames', async () => {
  const base = sharp({ create: { width: 800, height: 480, channels: 3, background: 'white' } })
  const png = await base.clone().png().withMetadata().toBuffer(),
    jpeg = await base.clone().jpeg().withMetadata().toBuffer()
  for (const [type, bytes] of [
    ['jpeg', jpeg],
    ['png', png],
  ] as const) {
    const data = await validateEvidence('TEST.' + type, 'image/' + type, bytes)
    const meta = await sharp(data).metadata()
    expect(meta).toMatchObject({ width: 800, height: 480, format: type })
    expect(meta.exif).toBeUndefined()
  }
  for (const name of ['../file.png', 'a\\b.png', 'x\u202ey.png', 'C:test.png', 'a\n.png'])
    await expect(validateEvidence(name, 'image/png', png)).rejects.toThrow()
  const anim = Buffer.from(png)
  anim.write('acTL', 12)
  const huge = await sharp({
    create: { width: 4100, height: 3000, channels: 3, background: 'white' },
  })
    .png()
    .toBuffer()
  for (const data of [huge, anim, Buffer.alloc(0), png.subarray(0, 28)])
    await expect(validateEvidence('TEST.png', 'image/png', data)).rejects.toThrow()
  await expect(validateEvidence('TEST.svg', 'image/svg+xml', png)).rejects.toMatchObject({
    status: 415,
  })
  await expect(validateEvidence('TEST.png', 'image/png', jpeg)).rejects.toMatchObject({
    status: 415,
  })
  await expect(
    validateEvidence('TEST.png', 'image/png', Buffer.alloc(fileLimit + 1)),
  ).rejects.toMatchObject({ status: 413 })
})
function stream() {
  const req = Object.assign(new Readable({ read() {} }), {
    get: (name: string) =>
      name === 'content-type' ? 'multipart/form-data; boundary=test' : undefined,
  })
  return req as unknown as Request
}
it('bounds chunked requests, abort and multipart read deadline', async () => {
  const req = stream(),
    reading = uploadInput(req)
  req.push(Buffer.alloc(fileLimit + 32769))
  await expect(reading).rejects.toMatchObject({ status: 413 })
  const aborted = stream(),
    bad = uploadInput(aborted)
  aborted.emit('aborted')
  await expect(bad).rejects.toMatchObject({ status: 400 })
  vi.useFakeTimers()
  try {
    const expired = expect(uploadInput(stream())).rejects.toMatchObject({ status: 408 })
    await vi.advanceTimersByTimeAsync(30000)
    await expired
  } finally {
    vi.useRealTimers()
  }
})
