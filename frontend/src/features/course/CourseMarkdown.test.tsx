// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { CourseMarkdown, LessonVideo } from './CourseMarkdown'
afterEach(cleanup)
describe('Safe course content rendering', () => {
  it('renders the supported Markdown subset', () => {
    const { container } = render(
      <CourseMarkdown
        source={'# Heading\n**Bold** and `code`\n- List item\n```\n<script>literal</script>\n```'}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Heading' })).toBeTruthy()
    expect(container.querySelector('strong')?.textContent).toBe('Bold')
    expect(container.querySelector('li')?.textContent).toBe('List item')
    expect(container.querySelector('pre')?.textContent).toContain('<script>literal</script>')
    expect(container.querySelector('script')).toBeNull()
  })
  it('does not execute HTML, inline handlers, dangerous links or embed remote images', () => {
    const { container } = render(
      <CourseMarkdown
        source={
          '<img src=x onerror=alert(1)>\n[bad](javascript:alert(1))\n![image](https://example.test/a.png)\n<iframe src="https://example.test"></iframe>'
        }
      />,
    )
    expect(container.querySelector('img, iframe, script, [onerror]')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
  })
  it('allows only HTTPS video links with opener protection', () => {
    const { rerender } = render(<LessonVideo url="javascript:alert(1)" />)
    expect(screen.queryByRole('link')).toBeNull()
    rerender(<LessonVideo url="https://example.test/video" />)
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('https://example.test/video')
    expect(link.getAttribute('rel')).toContain('noopener')
  })
})
