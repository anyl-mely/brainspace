import { describe, expect, it } from 'vitest'
import {
  catalogQuerySchema,
  createCourseSchema,
  instructorQuerySchema,
  updateCourseSchema,
  lifecycleReasonSchema,
  adminLifecycleSchema,
} from '../src/modules/course/course.schemas.js'
import { escapeCourseSearch } from '../src/modules/course/course.service.js'

const valid = { title: 'React cơ bản', category: 'Lập trình', level: 'BEGINNER' }
describe('M2-B course contract', () => {
  it('normalizes editable fields', () => {
    expect(
      createCourseSchema.parse({ ...valid, title: ' React ', category: ' Lập trình ' }),
    ).toMatchObject({ title: 'React', category: 'Lập trình' })
  })
  it.each([
    { title: '' },
    { title: 'a\u0000b' },
    { title: 'a'.repeat(151) },
    { category: ' ' },
    { category: 'a'.repeat(81) },
    { level: 'EXPERT' },
    { description: 'a'.repeat(10001) },
    { status: 'PUBLISHED' },
    { instructorId: 'spoof' },
    { moderationReason: 'spoof' },
  ])('rejects invalid or server-owned create fields: %j', (patch) => {
    expect(createCourseSchema.safeParse({ ...valid, ...patch }).success).toBe(false)
  })
  it('rejects empty patches and mass assignment', () => {
    expect(updateCourseSchema.safeParse({}).success).toBe(false)
    expect(updateCourseSchema.safeParse({ status: 'PUBLISHED' }).success).toBe(false)
    expect(updateCourseSchema.safeParse({ instructorId: 'spoof' }).success).toBe(false)
    expect(updateCourseSchema.parse({ description: '' })).toEqual({ description: '' })
  })
  it('defaults public pagination', () => {
    expect(catalogQuerySchema.parse({})).toEqual({ page: 1, limit: 20 })
  })
  it.each([
    { page: '0' },
    { page: '1001' },
    { page: '1.5' },
    { limit: '101' },
    { limit: ['1', '2'] },
    { limit: '1e2' },
    { status: 'DRAFT' },
  ])('rejects malformed or unauthorized catalog filter: %j', (query) => {
    expect(catalogQuerySchema.safeParse(query).success).toBe(false)
  })
  it('accepts bounded instructor filters', () => {
    expect(
      instructorQuerySchema.parse({
        page: '2',
        limit: '10',
        status: 'REJECTED',
        level: 'BEGINNER',
      }),
    ).toMatchObject({ page: 2, limit: 10, status: 'REJECTED', level: 'BEGINNER' })
  })
  it('treats SQL LIKE wildcards as literal search text', () => {
    expect(escapeCourseSearch('100%_\\')).toBe('100\\%\\_\\\\')
  })
})

describe('Course lifecycle reason schemas', () => {
  it('allows an optional instructor reason and requires an admin reason', () => {
    expect(lifecycleReasonSchema.safeParse({}).success).toBe(true)
    expect(lifecycleReasonSchema.safeParse({ reason: 'Tạm dừng cập nhật' }).success).toBe(true)
    expect(adminLifecycleSchema.safeParse({}).success).toBe(false)
    expect(adminLifecycleSchema.safeParse({ reason: ' ' }).success).toBe(false)
    expect(adminLifecycleSchema.safeParse({ reason: 'Quản trị lưu trữ' }).success).toBe(true)
  })
})
