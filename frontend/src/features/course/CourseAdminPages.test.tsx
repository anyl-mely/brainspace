// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router'
import type { ReactNode } from 'react'
import { CourseModerationPage, CourseReviewPage } from './CourseAdminPages'

vi.mock('../../components/ui/ConfirmationDialog', () => ({
  ConfirmationDialog: ({
    children,
    error,
    onConfirm,
    onCancel,
    busy,
    confirmDisabled,
    confirmLabel,
    tone,
  }: {
    children: ReactNode
    error?: string
    onConfirm: () => void
    onCancel: () => void
    busy: boolean
    confirmDisabled?: boolean
    confirmLabel: string
    tone: string
  }) => (
    <div role="dialog" data-tone={tone}>
      {children}
      {error && <p>{error}</p>}
      <button disabled={busy || confirmDisabled || !!error} onClick={onConfirm}>
        {confirmLabel}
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
function renderReview(status = 'PENDING') {
  const course = {
    id,
    title: 'NodeJS',
    status,
    updatedAt: '2026-12-09T00:00:00.000Z',
    category: 'Backend',
    description: 'Course',
    instructor: { displayName: 'Instructor' },
    moderationReason: null,
  }
  const outline = {
    id,
    status,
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
  const refetch = vi.fn(async () => ({ data: { ...course }, error: null as Error | null }))
  const fetching = { metadata: false }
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
      return {
        data,
        isPending: false,
        isFetching: path.endsWith(id) && fetching.metadata,
        error: null,
        refetch: path.endsWith(id) ? refetch : vi.fn(async () => ({ data, error: null })),
      }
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
  return {
    course,
    outline,
    mutate,
    refetch,
    fetching,
    unmount: view.unmount,
    refresh: () => view.rerender(tree()),
  }
}
const enterReason = (value: string) =>
  fireEvent.change(screen.getByLabelText('Lý do (bắt buộc)'), { target: { value } })
const dialog = () => within(screen.getByRole('dialog'))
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
    fireEvent.click(screen.getByRole('button', { name: 'Đến phần xem trước' }))
    expect(screen.getByRole('heading', { name: 'Xem trước bài học' })).toBe(document.activeElement)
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
    expect(screen.getByRole('button', { name: 'Lưu trữ' }).className).toContain('bg-amber-100')
    enterReason('Kiểm tra')
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }))
    expect(screen.getByRole('dialog').getAttribute('data-tone')).toBe('destructive')
    fireEvent.click(dialog().getByRole('button', { name: 'Hủy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }))
    expect(screen.getByRole('dialog').getAttribute('data-tone')).toBe('warning')
  })
  it('sends the timestamp of the reviewed revision with approval', () => {
    const { mutate, course } = renderReview()
    enterReason('Đạt')
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Phê duyệt và xuất bản' }))
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        json: { status: 'PUBLISHED', reason: 'Đạt', expectedUpdatedAt: course.updatedAt },
      }),
      expect.anything(),
    )
  })
  it('does not silently replace the reviewed revision during confirmation', () => {
    const { mutate, course, refresh } = renderReview()
    enterReason('Đạt')
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }))
    course.updatedAt = '2026-12-10T00:00:00.000Z'
    refresh()
    const confirm = dialog().getByRole('button', { name: 'Phê duyệt và xuất bản' })
    expect(confirm).toHaveProperty('disabled', true)
    fireEvent.click(confirm)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('explains why approval is unavailable and validates the existing reason limit', () => {
    const { outline, refresh } = renderReview()
    const approve = screen.getByRole('button', { name: 'Phê duyệt' })
    enterReason('   ')
    expect(screen.getByLabelText('Lý do (bắt buộc)').getAttribute('aria-invalid')).toBe('true')
    expect(approve).toHaveProperty('disabled', true)
    enterReason('a'.repeat(1001))
    expect(approve).toHaveProperty('disabled', true)
    enterReason('a'.repeat(1000))
    expect(approve).toHaveProperty('disabled', false)
    outline.total = 0
    refresh()
    expect(approve).toHaveProperty('disabled', true)
    expect(screen.getByText(/cần ít nhất một bài/)).toBeTruthy()
  })

  it.each([
    ['PENDING', 'Lưu trữ', 'Lưu trữ khóa học', 'archive', 'Học viên không được truy cập'],
    [
      'PUBLISHED',
      'Lưu trữ khóa học',
      'Lưu trữ khóa học',
      'archive',
      'Học viên đã ghi danh vẫn được truy cập',
    ],
    ['ARCHIVED', 'Khôi phục về bản nháp', 'Khôi phục về bản nháp', 'restore', 'cần được duyệt lại'],
  ])(
    'checks the latest revision and keeps the lifecycle payload for %s',
    async (status, trigger, label, path, impact) => {
      const { mutate, refetch } = renderReview(status)
      enterReason('  Lý do hợp lệ  ')
      fireEvent.click(screen.getByRole('button', { name: trigger }))
      expect(dialog().getByText((text) => text.includes(impact))).toBeTruthy()
      const confirm = dialog().getByRole('button', { name: label })
      fireEvent.click(confirm)
      fireEvent.click(confirm)
      await waitFor(() => expect(mutate).toHaveBeenCalledTimes(1))
      expect(refetch).toHaveBeenCalledTimes(1)
      expect(mutate).toHaveBeenCalledWith(
        expect.objectContaining({
          path: `/admin/courses/${id}/${path}`,
          method: 'POST',
          json: { reason: 'Lý do hợp lệ' },
        }),
        expect.anything(),
      )
    },
  )

  it('blocks the lifecycle confirmation during a refetch and rejects a newer result', async () => {
    const { mutate, course, refetch, fetching, refresh } = renderReview('PUBLISHED')
    enterReason('Lý do hợp lệ')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ khóa học' }))
    const confirm = dialog().getByRole('button', { name: 'Lưu trữ khóa học' })
    fetching.metadata = true
    refresh()
    expect(confirm).toHaveProperty('disabled', true)
    fireEvent.click(confirm)
    expect(refetch).not.toHaveBeenCalled()
    fetching.metadata = false
    refresh()
    refetch.mockResolvedValueOnce({ data: { ...course, status: 'PENDING' }, error: null })
    fireEvent.click(confirm)
    await waitFor(() => expect(dialog().getByText(/Phiên bản khóa học đã thay đổi/)).toBeTruthy())
    expect(confirm).toHaveProperty('disabled', true)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('does not dispatch the lifecycle command when leaving during the preflight', async () => {
    const { course, mutate, refetch, unmount } = renderReview('ARCHIVED')
    let resolve!: (result: { data: typeof course; error: null }) => void
    refetch.mockReturnValueOnce(
      new Promise((complete) => {
        resolve = complete
      }),
    )
    enterReason('Lý do hợp lệ')
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục về bản nháp' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Khôi phục về bản nháp' }))
    expect(refetch).toHaveBeenCalled()
    unmount()
    await act(async () => resolve({ data: course, error: null }))
    expect(mutate).not.toHaveBeenCalled()
  })
})

describe('Admin moderation queue', () => {
  it('uses the URL for filters and page, restoring both on back and forward', () => {
    mocks.useCourseQuery.mockReturnValue({
      data: { items: [], pagination: { page: 1, limit: 20, total: 0 } },
      isPending: false,
      isFetching: false,
      error: null,
      refetch: vi.fn(),
    })
    function HistoryControls() {
      const navigate = useNavigate()
      return (
        <>
          <output aria-label="URL">{useLocation().search}</output>
          <button onClick={() => void navigate(-1)}>Back</button>
          <button onClick={() => void navigate(1)}>Forward</button>
        </>
      )
    }
    render(
      <MemoryRouter initialEntries={['/admin/courses?page=3&status=PUBLISHED&search=Node']}>
        <CourseModerationPage />
        <HistoryControls />
      </MemoryRouter>,
    )
    expect(screen.getByLabelText('Tìm kiếm')).toHaveProperty('value', 'Node')
    expect(mocks.useCourseQuery.mock.lastCall?.[0]).toContain('page=3')
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'PENDING' } })
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
    expect(screen.getByLabelText('URL').textContent).toBe('?search=Node')
    expect(mocks.useCourseQuery.mock.lastCall?.[0]).toBe(
      '/admin/courses?page=1&limit=20&search=Node&status=PENDING',
    )
    expect(screen.getByText('Không có khóa học chờ duyệt phù hợp.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByLabelText('Trạng thái')).toHaveProperty('value', 'PUBLISHED')
    expect(mocks.useCourseQuery.mock.lastCall?.[0]).toContain('page=3')
    fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
    expect(screen.getByLabelText('Trạng thái')).toHaveProperty('value', 'PENDING')
  })
})
