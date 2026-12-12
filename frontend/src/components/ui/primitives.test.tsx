// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  Alert,
  Avatar,
  Button,
  EmptyState,
  LoadingState,
  MetricCard,
  PageHeader,
  RoleBadge,
  StatusBadge,
  TextInput,
} from './primitives'

afterEach(cleanup)

describe('Shared UI primitives', () => {
  it('defaults to non-submit buttons and allows explicit submit', () => {
    render(
      <>
        <Button>Đóng</Button>
        <Button type="submit">Lưu</Button>
      </>,
    )
    expect((screen.getByRole('button', { name: 'Đóng' }) as HTMLButtonElement).type).toBe('button')
    expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).type).toBe('submit')
  })
  it('prevents clicks while busy', () => {
    const onClick = vi.fn()
    render(
      <Button busy onClick={onClick}>
        Đang lưu
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Đang lưu' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
  it('supports a warning button with the default focus, click and busy behavior', () => {
    const onClick = vi.fn()
    const { rerender } = render(
      <Button variant="warning" onClick={onClick}>
        Lưu trữ
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Lưu trữ' })
    expect(button.classList.contains('bg-amber-100')).toBe(true)
    expect(button.classList.contains('focus-visible:outline-2')).toBe(true)
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(
      <Button variant="warning" busy onClick={onClick}>
        Lưu trữ
      </Button>,
    )
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
  it('preserves native form attributes and accessible labels', () => {
    render(
      <label>
        Địa chỉ email
        <TextInput type="email" required autoComplete="email" />
      </label>,
    )
    const input = screen.getByLabelText('Địa chỉ email') as HTMLInputElement
    expect(input.type).toBe('email')
    expect(input.required).toBe(true)
    expect(input.autocomplete).toBe('email')
  })
  it('exposes error and loading semantics', () => {
    render(
      <>
        <Alert tone="error">Không thể lưu</Alert>
        <LoadingState label="Đang tải hồ sơ" />
      </>,
    )
    expect(screen.getByRole('alert').textContent).toBe('Không thể lưu')
    expect(screen.getByRole('status').textContent).toBe('Đang tải hồ sơ')
  })
  it('localizes role and status labels', () => {
    render(
      <>
        <RoleBadge role="INSTRUCTOR" />
        <StatusBadge status="LOCKED" />
      </>,
    )
    expect(screen.getByText('Giảng viên')).toBeTruthy()
    expect(screen.getByText('Đã khóa')).toBeTruthy()
  })
  it('renders headings and meaningful empty states', () => {
    render(
      <>
        <PageHeader title="Hồ sơ cá nhân" />
        <EmptyState title="Chưa có tài liệu" />
      </>,
    )
    expect(screen.getByRole('heading', { name: 'Hồ sơ cá nhân' })).toBeTruthy()
    expect(screen.getByText('Chưa có tài liệu')).toBeTruthy()
  })
  it('provides initials without loading a remote avatar', () => {
    render(<Avatar name="Nguyễn An" />)
    expect(screen.getByText('NA').getAttribute('aria-hidden')).toBe('true')
    expect(screen.queryByRole('img')).toBeNull()
  })
  it('formats numerical metrics for Vietnamese users', () => {
    render(<MetricCard label="Lượt học" value={1234} />)
    expect(screen.getByText(new Intl.NumberFormat('vi-VN').format(1234))).toBeTruthy()
  })
})
