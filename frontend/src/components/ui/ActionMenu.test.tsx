// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ActionMenu } from './ActionMenu'

const makeItems = () => [
  { id: 'view', label: 'Xem chi tiết', onSelect: vi.fn() },
  { id: 'lock', label: 'Khóa tài khoản', onSelect: vi.fn(), tone: 'danger' as const },
]
const trigger = () => screen.getByRole('button', { name: 'Thao tác A' })
const first = () => screen.getByRole('menuitem', { name: 'Xem chi tiết' })
const last = () => screen.getByRole('menuitem', { name: 'Khóa tài khoản' })

afterEach(cleanup)

describe('Shared ActionMenu', () => {
  it('opens in a portal outside the clipped container and focuses the first item', () => {
    const { container } = render(
      <div className="overflow-x-auto">
        <ActionMenu label="Thao tác A" items={makeItems()} />
      </div>,
    )
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger())
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(container.contains(screen.getByRole('menu'))).toBe(false)
    expect(document.activeElement).toBe(first())
  })
  it('selects only the clicked action, closes and restores trigger focus', () => {
    const items = makeItems()
    render(<ActionMenu label="Thao tác A" items={items} />)
    fireEvent.click(trigger())
    fireEvent.click(last())
    expect(items[1]?.onSelect).toHaveBeenCalledTimes(1)
    expect(items[0]?.onSelect).not.toHaveBeenCalled()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })
  it('supports ArrowDown, ArrowUp, Home and End with wraparound', () => {
    render(<ActionMenu label="Thao tác A" items={makeItems()} />)
    fireEvent.keyDown(trigger(), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(last())
    fireEvent.keyDown(last(), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(first())
    fireEvent.keyDown(first(), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(last())
    fireEvent.keyDown(last(), { key: 'Home' })
    expect(document.activeElement).toBe(first())
    fireEvent.keyDown(first(), { key: 'End' })
    expect(document.activeElement).toBe(last())
  })
  it('dismisses with Escape without invoking an action', () => {
    const items = makeItems()
    render(<ActionMenu label="Thao tác A" items={items} />)
    fireEvent.click(trigger())
    fireEvent.keyDown(first(), { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect(items.every((item) => item.onSelect.mock.calls.length === 0)).toBe(true)
  })
  it('dismisses on outside pointer without stealing focus', () => {
    render(
      <>
        <ActionMenu label="Thao tác A" items={makeItems()} />
        <button>Khác</button>
      </>,
    )
    fireEvent.click(trigger())
    const outside = screen.getByRole('button', { name: 'Khác' })
    fireEvent.pointerDown(outside)
    outside.focus()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(outside)
  })
  it('closes on Tab so native focus can continue from the trigger', () => {
    render(<ActionMenu label="Thao tác A" items={makeItems()} />)
    fireEvent.click(trigger())
    fireEvent.keyDown(first(), { key: 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })
  it('only leaves one menu open when another trigger is used', () => {
    render(
      <>
        <ActionMenu label="Thao tác A" items={makeItems()} />
        <ActionMenu label="Thao tác B" items={makeItems()} />
      </>,
    )
    fireEvent.click(trigger())
    const other = screen.getByRole('button', { name: 'Thao tác B' })
    fireEvent.pointerDown(other)
    fireEvent.click(other)
    expect(screen.getAllByRole('menu')).toHaveLength(1)
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    expect(other.getAttribute('aria-expanded')).toBe('true')
  })
  it('closes on viewport resize to avoid a detached menu', () => {
    render(<ActionMenu label="Thao tác A" items={makeItems()} />)
    fireEvent.click(trigger())
    fireEvent(window, new Event('resize'))
    expect(screen.queryByRole('menu')).toBeNull()
  })
  it('does not open when disabled', () => {
    render(<ActionMenu label="Thao tác A" items={makeItems()} disabled />)
    fireEvent.click(trigger())
    expect((trigger() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('keeps an unavailable action discoverable but never executes it', () => {
    const onSelect = vi.fn()
    render(
      <ActionMenu
        compact
        label="Thao tác A"
        items={[
          {
            id: 'delete',
            label: 'Xóa bài học',
            disabledReason: 'Đã có học viên ghi danh.',
            onSelect,
          },
        ]}
      />,
    )
    expect(trigger().className).toContain('shrink-0')
    fireEvent.click(trigger())
    const item = screen.getByRole('menuitem', { name: /Xóa bài học/ })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('Đã có học viên ghi danh.')).toBeTruthy()
    fireEvent.click(item)
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeTruthy()
  })
})
