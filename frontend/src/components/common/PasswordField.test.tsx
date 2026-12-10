// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { FormEvent } from 'react'
import { PasswordField } from './PasswordField'

afterEach(cleanup)

describe('PasswordField', () => {
  it('is hidden by default and preserves the typed value when toggled', () => {
    render(<PasswordField label="Mật khẩu" autoComplete="current-password" required />)
    const input = screen.getByLabelText('Mật khẩu') as HTMLInputElement
    expect(input.type).toBe('password')
    expect(input.autocomplete).toBe('current-password')
    expect(input.required).toBe(true)
    fireEvent.change(input, { target: { value: 'example-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }))
    expect(input.type).toBe('text')
    expect(input.value).toBe('example-password')
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }))
    expect(input.type).toBe('password')
    expect(input.value).toBe('example-password')
  })

  it('keeps fields independent and does not submit the form', () => {
    const onSubmit = vi.fn((event: FormEvent) => event.preventDefault())
    render(
      <form onSubmit={onSubmit}>
        <PasswordField label="Mật khẩu mới" />
        <PasswordField label="Xác nhận mật khẩu" />
      </form>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu mới' }))
    expect((screen.getByLabelText('Mật khẩu mới') as HTMLInputElement).type).toBe('text')
    expect((screen.getByLabelText('Xác nhận mật khẩu') as HTMLInputElement).type).toBe('password')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('disables the visibility button when the input is disabled', () => {
    render(<PasswordField label="Mật khẩu" disabled />)
    expect(
      (screen.getByRole('button', { name: 'Hiện mật khẩu' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    expect((screen.getByLabelText('Mật khẩu') as HTMLInputElement).disabled).toBe(true)
  })
})

describe('Password field validation guidance (v4.6.2)', () => {
  it('associates optional help with the input without replacing external descriptions', () => {
    render(
      <>
        <p id="external-help">Thông tin bổ sung</p>
        <PasswordField
          label="Mật khẩu mới"
          hint="8–72 byte UTF-8"
          aria-describedby="external-help"
        />
      </>,
    )
    const input = screen.getByLabelText('Mật khẩu mới')
    const help = screen.getByText('8–72 byte UTF-8')
    expect(input.getAttribute('aria-describedby')?.split(' ')).toEqual(['external-help', help.id])
  })
  it('localizes missing-password native validation and clears it on input', () => {
    render(<PasswordField label="Mật khẩu" required />)
    const input = screen.getByLabelText('Mật khẩu') as HTMLInputElement
    fireEvent.invalid(input)
    expect(input.validationMessage).toBe('Vui lòng nhập mật khẩu.')
    fireEvent.input(input, { target: { value: 'a'.repeat(8) } })
    expect(input.validationMessage).toBe('')
  })
})
