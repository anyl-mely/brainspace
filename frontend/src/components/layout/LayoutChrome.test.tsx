// @vitest-environment jsdom
import { authExperienceMode } from './layout-policy'
import { getWorkspaceModel } from './workspace-navigation'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter } from 'react-router'
import { AuthExperience } from './AuthExperience'
import { BrandLink, ResponsiveNavigation, SkipLink } from './LayoutChrome'

afterEach(cleanup)

describe('Shared application layouts', () => {
  it('keeps the public brand target and skip link', () => {
    render(
      <MemoryRouter>
        <BrandLink />
        <SkipLink />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'BrainSpace' }).getAttribute('href')).toBe('/')
    expect(
      screen.getByRole('link', { name: 'Chuyển đến nội dung chính' }).getAttribute('href'),
    ).toBe('#main-content')
  })

  it('expands and collapses a single navigation disclosure', () => {
    render(
      <MemoryRouter>
        <ResponsiveNavigation label="Điều hướng thử">
          <Link to="/courses">Khóa học</Link>
        </ResponsiveNavigation>
      </MemoryRouter>,
    )
    const toggle = screen.getByRole('button', { name: 'Điều hướng thử' })
    const target = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
    expect(target?.tagName).toBe('NAV')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })

  it('closes navigation with Escape and restores toggle focus', () => {
    render(
      <MemoryRouter>
        <ResponsiveNavigation label="Điều hướng thử">
          <Link to="/courses">Khóa học</Link>
        </ResponsiveNavigation>
      </MemoryRouter>,
    )
    const toggle = screen.getByRole('button', { name: 'Điều hướng thử' })
    fireEvent.click(toggle)
    const link = screen.getByRole('link', { name: 'Khóa học' })
    link.focus()
    fireEvent.keyDown(link, { key: 'Escape' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle)
  })

  it('closes the mobile disclosure when a navigation link is selected', () => {
    render(
      <MemoryRouter initialEntries={['/courses']}>
        <ResponsiveNavigation label="Điều hướng thử">
          <Link to="/courses">Khóa học</Link>
        </ResponsiveNavigation>
      </MemoryRouter>,
    )
    const toggle = screen.getByRole('button', { name: 'Điều hướng thử' })
    fireEvent.click(toggle)
    fireEvent.click(screen.getByRole('link', { name: 'Khóa học' }))
    expect(
      screen.getByRole('button', { name: 'Điều hướng thử' }).getAttribute('aria-expanded'),
    ).toBe('false')
  })

  it('groups navigation by the learning journey and keeps settings last', () => {
    const sections = getWorkspaceModel('STUDENT', '/app').sections
    expect(sections.map((section) => section.title)).toEqual([
      '',
      'Học tập',
      'Tri thức & AI',
      'Luyện tập',
      'Phân tích',
      'Tài khoản',
    ])
    expect(
      sections.find((section) => section.id === 'knowledge')?.items.map((item) => item.path),
    ).toEqual(['/app/library', '/app/notes', '/app/tutor'])
    expect(sections.at(-1)?.items.map((item) => item.path)).toEqual([
      '/app/instructor-application',
      '/profile',
    ])
  })

  it('recognizes the existing authentication routes only', () => {
    expect(authExperienceMode('/login')).toBe('login')
    expect(authExperienceMode('/register')).toBe('registration')
    expect(authExperienceMode('/verify-email')).toBe('registration')
    expect(authExperienceMode('/resend-verification')).toBe('registration')
    expect(authExperienceMode('/forgot-password')).toBe('recovery')
    expect(authExperienceMode('/reset-password')).toBe('recovery')
    expect(authExperienceMode('/courses')).toBeNull()
    expect(authExperienceMode('/admin/users')).toBeNull()
  })

  it('composes authentication presentation without replacing feature children', () => {
    render(
      <AuthExperience mode="registration">
        <h1>Đăng ký</h1>
        <label>
          Địa chỉ email
          <input type="email" />
        </label>
      </AuthExperience>,
    )
    expect(screen.getByRole('heading', { name: 'Đăng ký' })).toBeTruthy()
    expect(screen.getByLabelText('Địa chỉ email')).toBeTruthy()
    expect(screen.getByText('Xác thực mã OTP')).toBeTruthy()
  })
})
