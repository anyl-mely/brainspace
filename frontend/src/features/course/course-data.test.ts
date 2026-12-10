import { describe, expect, it } from 'vitest'
import {
  buildCourseQuery,
  catalogSuffix,
  safeHttpsUrl,
  shiftOrder,
  metadataInputSchema,
  lessonInputSchema,
  auditSchema,
  courseAnalyticsSchema,
} from './course-data'
describe('Course UI policy', () => {
  it('encodes bounded filters and omits empty filters', () => {
    const params = new URLSearchParams(
      buildCourseQuery(2, { search: ' C# & JS ', level: 'BEGINNER', category: '' }),
    )
    expect(params.get('page')).toBe('2')
    expect(params.get('limit')).toBe('20')
    expect(params.get('search')).toBe('C# & JS')
    expect(params.has('category')).toBe(false)
  })
  it('preserves only the Instructor learning workspace hint', () => {
    expect(catalogSuffix('INSTRUCTOR', '?workspace=learning')).toBe('?workspace=learning')
    expect(catalogSuffix('STUDENT', '?workspace=learning')).toBe('')
    expect(catalogSuffix('INSTRUCTOR', '?workspace=learning&workspace=teaching')).toBe('')
  })
  it('produces a complete reordered sibling list without mutation', () => {
    const ids = ['a', 'b', 'c']
    expect(shiftOrder(ids, 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(shiftOrder(ids, 'a', -1)).toEqual(ids)
    expect(ids).toEqual(['a', 'b', 'c'])
  })
  it.each([
    'javascript:alert(1)',
    'http://example.test',
    'https://a:b@example.test',
    'data:text/html,1',
    'not-url',
  ])('denies unsafe links: %s', (url) => expect(safeHttpsUrl(url)).toBeNull())
  it('validates metadata and lesson fields before submitting', () => {
    expect(
      metadataInputSchema.safeParse({
        title: 'a',
        category: 'c',
        level: 'BEGINNER',
        description: '',
      }).success,
    ).toBe(true)
    expect(
      metadataInputSchema.safeParse({
        title: ' ',
        category: 'c',
        level: 'BEGINNER',
        description: '',
      }).success,
    ).toBe(false)
    expect(lessonInputSchema.safeParse({ title: 'a', markdown: '', videoUrl: null }).success).toBe(
      true,
    )
    expect(
      lessonInputSchema.safeParse({ title: 'a', markdown: '', videoUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false)
  })
})

describe('Course lifecycle response contracts', () => {
  it('validates status counts and audit actor metadata', () => {
    expect(
      courseAnalyticsSchema.safeParse({
        total: 5,
        draft: 1,
        pending: 1,
        published: 1,
        rejected: 1,
        archived: 1,
      }).success,
    ).toBe(true)
    expect(
      auditSchema.shape.items.element.safeParse({
        id: '10000000-0000-4000-8000-000000000001',
        createdAt: '2026-12-09T00:00:00.000Z',
        actorId: '20000000-0000-4000-8000-000000000001',
        actorRole: 'ADMIN',
        actorDisplayName: 'Admin',
        courseId: '30000000-0000-4000-8000-000000000001',
        courseTitle: 'NodeJS',
        beforeStatus: 'PENDING',
        afterStatus: 'PUBLISHED',
        reason: 'Approved',
      }).success,
    ).toBe(true)
  })
})
