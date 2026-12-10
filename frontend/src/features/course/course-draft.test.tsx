// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCourseDraft } from './course-draft'

afterEach(cleanup)

describe('Course draft lifecycle', () => {
  it('preserves a dirty draft during refetch and resets only after a successful save', () => {
    const onDirty = vi.fn()
    const { result, rerender } = renderHook(({ title }) => useCourseDraft({ title }, onDirty), {
      initialProps: { title: 'Original' },
    })
    act(() => result.current.update('title', 'My unsaved change'))
    rerender({ title: 'Refetched' })
    expect(result.current.values.title).toBe('My unsaved change')
    expect(result.current.dirty).toBe(true)
    act(() => result.current.markSaved({ title: 'My saved change' }))
    expect(result.current.values.title).toBe('My saved change')
    expect(result.current.dirty).toBe(false)
    rerender({ title: 'Latest server title' })
    expect(result.current.values.title).toBe('Latest server title')
    expect(onDirty).toHaveBeenLastCalledWith(false)
  })
})
