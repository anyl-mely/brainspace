// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { ReactNode } from 'react'
import { CourseReviewPage } from './CourseAdminPages'

vi.mock('../../components/ui/ConfirmationDialog', () => ({
  ConfirmationDialog: ({
    children,
    error,
    onConfirm,
    onCancel,
    busy,
  }: {
    children: ReactNode
    error?: string
    onConfirm: () => void
    onCancel: () => void
    busy: boolean
  }) => (
    <div role="dialog">
      {children}
      {error && <p>{error}</p>}
      <button disabled={busy || !!error} onClick={onConfirm}>
        Xác nhận
      </button>
      <button disabled={busy} onClick={onCancel}>
        Hủy
      </button>
    </div>
  ),
}))

const mocks = vi.hoisted(() => ({ useCourseQuery: vi.fn(), useCourseCommand: vi.fn() }))
vi.mock('./course-hooks', () => ({
  courseError: () => 'Lỗi kiểm thử',
  useCourseQuery: mocks.useCourseQuery,
  useCourseCommand: mocks.useCourseCommand,
}))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
const id = '10000000-0000-4000-8000-000000000001'
const first = '20000000-0000-4000-8000-000000000001'
const second = '20000000-0000-4000-8000-000000000002'
function renderReview() {
  const course = {
    id,
    title: 'NodeJS',
    status: 'PENDING',
    updatedAt: '2026-12-09T00:00:00.000Z',
    category: 'Backend',
    description: 'Course',
    instructor: { displayName: 'Instructor' },
    moderationReason: null,
  }
  const outline = {
    id,
    status: 'PENDING',
    total: 2,
    chapters: [
      {
        id: 'chapter',
        title: 'Chapter',
        lessons: [
          { id: first, title: 'Bài một' },
          { id: second, title: 'Bài hai' },
        ],
      },
    ],
  }
  mocks.useCourseQuery.mockImplementation(
    (path: string, _schema: unknown, _mode?: string, enabled = true) => {
      const data = !enabled
        ? undefined
        : path.endsWith('/content')
          ? outline
          : path.startsWith('/lessons/')
            ? {
                id: path.endsWith(first) ? first : second,
                courseId: id,
                title: path.endsWith(first) ? 'Bài một' : 'Bài hai',
                markdown: path.endsWith(first) ? 'Nội dung thứ nhất' : 'Nội dung thứ hai',
                videoUrl: null,
              }
            : course
      return { data, isPending: false, isFetching: false, error: null, refetch: vi.fn() }
    },
  )
  const mutate = vi.fn()
  mocks.useCourseCommand.mockReturnValue({
    mutate,
    reset: vi.fn(),
    isPending: false,
    error: null,
    isSuccess: false,
  })
  const tree = () => (
    <MemoryRouter initialEntries={[`/admin/courses/${id}`]}>
      <Routes>
        <Route path="/admin/courses/:courseId" element={<CourseReviewPage />} />
      </Routes>
    </MemoryRouter>
  )
  const view = render(tree())
  return { course, mutate, refresh: () => view.rerender(tree()) }
}
describe('Admin course lesson preview', () => {
  it('opens a lesson, switches selection and closes with the explicit button', () => {
    renderReview()
    const firstButton = screen.getByRole('button', { name: /Bài một/ })
    const secondButton = screen.getByRole('button', { name: /Bài hai/ })
    fireEvent.click(firstButton)
    expect(screen.getByText('Nội dung thứ nhất')).toBeTruthy()
    expect(firstButton.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(secondButton)
    expect(screen.queryByText('Nội dung thứ nhất')).toBeNull()
    expect(screen.getByText('Nội dung thứ hai')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng bài học' }))
    expect(screen.queryByText('Nội dung thứ hai')).toBeNull()
    expect(secondButton.getAttribute('aria-pressed')).toBe('false')
    expect(document.activeElement).toBe(secondButton)
  })
  it('toggles a selected lesson closed by clicking the same lesson again', () => {
    renderReview()
    const button = screen.getByRole('button', { name: /Bài một/ })
    fireEvent.click(button)
    expect(screen.getByText('Nội dung thứ nhất')).toBeTruthy()
    fireEvent.click(button)
    expect(screen.queryByText('Nội dung thứ nhất')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Đóng bài học' })).toBeNull()
  })
  it('uses visually distinct approval, rejection and archive controls', () => {
    renderReview()
    expect(screen.getByRole('button', { name: 'Phê duyệt' }).className).toContain('bg-indigo-600')
    expect(screen.getByRole('button', { name: 'Từ chối' }).className).toContain('bg-red-700')
    expect(screen.getByRole('button', { name: 'Lưu trữ' }).className).toContain('border-slate-300')
  })
  it('sends the timestamp of the reviewed revision with approval', () => {
    const { mutate, course } = renderReview()
    fireEvent.change(screen.getByLabelText('Lý do (bắt buộc)'), { target: { value: 'Đạt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        json: { status: 'PUBLISHED', reason: 'Đạt', expectedUpdatedAt: course.updatedAt },
      }),
      expect.anything(),
    )
  })
  it('does not silently replace the reviewed revision during confirmation', () => {
    const { mutate, course, refresh } = renderReview()
    fireEvent.change(screen.getByLabelText('Lý do (bắt buộc)'), { target: { value: 'Đạt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }))
    course.updatedAt = '2026-12-10T00:00:00.000Z'
    refresh()
    expect(screen.getByRole('button', { name: 'Xác nhận' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }))
    expect(mutate).not.toHaveBeenCalled()
  })
})
