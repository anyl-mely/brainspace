// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { ReactNode } from 'react'
import { CreateCoursePage, EditCoursePage } from './CourseTeachingPages'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthContext } from '../auth/auth.context'

vi.mock('../../components/ui/ConfirmationDialog', () => ({
  ConfirmationDialog: ({
    title,
    children,
    onCancel,
    onConfirm,
    busy,
  }: {
    title: string
    children: ReactNode
    onCancel: () => void
    onConfirm: () => void
    busy: boolean
  }) => (
    <div role="dialog" aria-label={title}>
      {children}
      <button disabled={busy} onClick={onCancel}>
        Hủy
      </button>
      <button disabled={busy} onClick={onConfirm}>
        Xác nhận
      </button>
    </div>
  ),
}))

function editorRouter(courseId: string) {
  return createMemoryRouter(
    [
      {
        path: '/instructor/courses/:courseId/edit',
        element: (
          <AuthContext.Provider
            value={{
              status: 'authenticated',
              user: { id: '30000000-0000-4000-8000-000000000001', role: 'INSTRUCTOR' },
            }}
          >
            <QueryClientProvider client={new QueryClient()}>
              <EditCoursePage />
            </QueryClientProvider>
          </AuthContext.Provider>
        ),
      },
      { path: '/instructor/courses/new', element: <CreateCoursePage /> },
      { path: '/instructor/courses', element: <h1>Course list</h1> },
    ],
    {
      initialEntries: ['/instructor/courses', `/instructor/courses/${courseId}/edit`],
      initialIndex: 1,
    },
  )
}

const mocks = vi.hoisted(() => ({
  useCourseQuery: vi.fn(),
  useCourseCommand: vi.fn(),
  useConfirmedCommand: vi.fn(),
}))
vi.mock('./course-hooks', () => ({
  courseError: () => 'Lỗi kiểm thử',
  useCourseQuery: mocks.useCourseQuery,
  useCourseCommand: mocks.useCourseCommand,
  useConfirmedCommand: mocks.useConfirmedCommand,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Instructor curriculum editor', () => {
  it('opens a saved lesson in the adjacent editor and exposes an explicit edit action', async () => {
    const courseId = '10000000-0000-4000-8000-000000000001'
    const lessonId = '20000000-0000-4000-8000-000000000001'
    const course = {
      id: courseId,
      title: 'NodeJS',
      description: 'Course',
      category: 'Backend',
      level: 'BEGINNER',
      status: 'DRAFT',
      createdAt: '2026-12-09T00:00:00.000Z',
      updatedAt: '2026-12-09T00:00:00.000Z',
      instructor: { displayName: 'Instructor' },
      instructorId: '30000000-0000-4000-8000-000000000001',
      moderationReason: null,
      chapterCount: 1,
      enrollmentCount: 0,
    }
    const outline = {
      id: courseId,
      title: 'NodeJS',
      status: 'DRAFT',
      chapters: [
        {
          id: '40000000-0000-4000-8000-000000000001',
          title: 'SQL',
          sortOrder: 1,
          lessons: [{ id: lessonId, title: 'PostgreSQL Create Table', sortOrder: 1 }],
        },
      ],
      completedIds: [],
      total: 1,
      progress: 0,
      canManage: true,
    }
    const lesson = {
      id: lessonId,
      chapterId: outline.chapters[0]!.id,
      courseId,
      title: 'PostgreSQL Create Table',
      sortOrder: 1,
      markdown: '# CREATE TABLE',
      videoUrl: null,
      completed: false,
      canComplete: false,
    }
    mocks.useCourseQuery.mockImplementation((path: string) =>
      path.endsWith('/content')
        ? { data: outline, isPending: false, error: null, refetch: vi.fn() }
        : path.startsWith('/lessons/')
          ? { data: lesson, isPending: false, error: null, refetch: vi.fn() }
          : { data: course, isPending: false, error: null, refetch: vi.fn() },
    )
    mocks.useCourseCommand.mockReturnValue({
      mutate: vi.fn(),
      isPending: false,
      error: null,
      isSuccess: false,
    })
    mocks.useConfirmedCommand.mockReturnValue({
      pending: null,
      mutation: { isPending: false, error: null },
      choose: vi.fn(),
      close: vi.fn(),
    })
    const router = editorRouter(courseId)
    const { container, rerender } = render(<RouterProvider router={router} />)
    expect(
      Array.from(container.querySelectorAll('div')).some((node) =>
        node.className.includes('xl:grid-cols-[minmax(19rem,0.9fr)_minmax(0,1.4fr)]'),
      ),
    ).toBe(true)
    fireEvent.click(
      screen.getByRole('button', { name: 'Thao tác bài học: PostgreSQL Create Table' }),
    )
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Chỉnh sửa bài học' }))
    expect(await screen.findByRole('heading', { name: 'Chỉnh sửa bài học' })).toBeTruthy()
    expect(screen.getByDisplayValue('PostgreSQL Create Table')).toBeTruthy()
    expect(screen.getByDisplayValue('# CREATE TABLE')).toBeTruthy()

    // Metadata and lesson drafts have independent lifetimes.
    fireEvent.change(screen.getByLabelText('Tên khóa học'), { target: { value: 'Unsaved title' } })
    fireEvent.change(screen.getByLabelText('Nội dung Markdown'), {
      target: { value: 'Unsaved lesson' },
    })
    course.updatedAt = '2026-12-10T00:00:00.000Z'
    course.description = 'Refetched description'
    rerender(<RouterProvider router={router} />)
    expect(screen.getByDisplayValue('Unsaved title')).toBeTruthy()
    expect(screen.getByDisplayValue('Unsaved lesson')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Gửi kiểm duyệt' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy' }))
    expect(screen.getByDisplayValue('Unsaved lesson')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }))
    expect(screen.queryByDisplayValue('Unsaved lesson')).toBeNull()
    expect(screen.getByDisplayValue('Unsaved title')).toBeTruthy()
    const unload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unload)
    expect(unload.defaultPrevented).toBe(true)
    // Back is a POP navigation, not a link click.
    await act(async () => {
      await router.navigate(-1)
    })
    expect(await screen.findByRole('dialog')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
    expect(screen.getByDisplayValue('Unsaved title')).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: /Khóa học của tôi/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/instructor/courses'))
  })

  it.each([true, false, undefined])(
    'shows restore only for confirmed instructor eligibility (%s)',
    (canRestore) => {
      const courseId = '10000000-0000-4000-8000-000000000001'
      const course = {
        id: courseId,
        title: 'NodeJS',
        description: 'Course',
        category: 'Backend',
        level: 'BEGINNER',
        status: 'ARCHIVED',
        createdAt: '2026-12-09T00:00:00.000Z',
        updatedAt: '2026-12-09T00:00:00.000Z',
        instructor: { displayName: 'Instructor' },
        instructorId: '30000000-0000-4000-8000-000000000001',
        moderationReason: null,
        chapterCount: 0,
        enrollmentCount: 0,
      }
      const outline = {
        id: courseId,
        title: 'NodeJS',
        status: 'ARCHIVED',
        chapters: [],
        completedIds: [],
        total: 0,
        progress: 0,
        canManage: true,
        canRestore,
      }
      mocks.useCourseQuery.mockImplementation((path: string) => ({
        data: path.endsWith('/content') ? outline : course,
        isPending: false,
        isFetching: false,
        error: null,
        refetch: vi.fn(),
      }))
      mocks.useCourseCommand.mockReturnValue({
        mutate: vi.fn(),
        isPending: false,
        error: null,
        isSuccess: false,
      })
      const choose = vi.fn()
      mocks.useConfirmedCommand.mockReturnValue({
        pending: null,
        mutation: { isPending: false, error: null },
        choose,
        close: vi.fn(),
      })
      render(<RouterProvider router={editorRouter(courseId)} />)
      const button = screen.queryByRole('button', { name: 'Khôi phục về bản nháp' })
      if (canRestore === true) {
        expect(button).toBeTruthy()
        if (!button) throw new Error('Missing restore button')
        fireEvent.click(button)
        expect(choose).toHaveBeenCalledWith(
          expect.objectContaining({
            command: expect.objectContaining({
              path: `/courses/${courseId}/restore`,
              method: 'POST',
            }),
          }),
        )
      } else {
        expect(button).toBeNull()
        expect(screen.getByText(/Liên hệ Admin để khôi phục/)).toBeTruthy()
        expect(choose).not.toHaveBeenCalled()
      }
    },
  )

  it.each([false, true, undefined])(
    'uses server-confirmed lesson and chapter deletion eligibility (%s blocked)',
    (blocked) => {
      const courseId = '10000000-0000-4000-8000-000000000001'
      const lessonId = '20000000-0000-4000-8000-000000000001'
      const chapterId = '40000000-0000-4000-8000-000000000001'
      const course = {
        id: courseId,
        title: 'NodeJS',
        description: 'Course',
        category: 'Backend',
        level: 'BEGINNER',
        status: 'DRAFT',
        createdAt: '2026-12-09T00:00:00.000Z',
        updatedAt: '2026-12-09T00:00:00.000Z',
        instructor: { displayName: 'Instructor' },
        instructorId: '30000000-0000-4000-8000-000000000001',
        moderationReason: null,
        chapterCount: 1,
        enrollmentCount: 1,
      }
      const deletionPolicy =
        blocked === undefined
          ? undefined
          : {
              blockedLessonIds: blocked ? [lessonId] : [],
              blockedChapterIds: blocked ? [chapterId] : [],
            }
      const outline = {
        id: courseId,
        title: 'NodeJS',
        status: 'DRAFT',
        chapters: [
          {
            id: chapterId,
            title: 'Chapter',
            sortOrder: 1,
            lessons: [{ id: lessonId, title: 'Bài học', sortOrder: 1 }],
          },
        ],
        total: 1,
        canManage: true,
        deletionPolicy,
      }
      mocks.useCourseQuery.mockImplementation((path: string) => ({
        data: path.endsWith('/content') ? outline : course,
        isPending: false,
        isFetching: false,
        error: null,
        refetch: vi.fn(),
      }))
      mocks.useCourseCommand.mockReturnValue({
        mutate: vi.fn(),
        isPending: false,
        error: null,
        isSuccess: false,
      })
      const choose = vi.fn()
      mocks.useConfirmedCommand.mockReturnValue({
        pending: null,
        mutation: { isPending: false, error: null },
        choose,
        close: vi.fn(),
      })
      render(<RouterProvider router={editorRouter(courseId)} />)
      fireEvent.click(screen.getByRole('button', { name: 'Thao tác bài học: Bài học' }))
      const item = screen.getByRole('menuitem', { name: /Xóa bài học/ })
      fireEvent.click(item)
      if (blocked !== false) {
        expect(item.getAttribute('aria-disabled')).toBe('true')
        expect(choose).not.toHaveBeenCalled()
        fireEvent.keyDown(item, { key: 'Escape' })
      } else {
        expect(item.getAttribute('aria-disabled')).toBeNull()
        expect(choose).toHaveBeenCalledWith(
          expect.objectContaining({
            command: expect.objectContaining({ path: `/lessons/${lessonId}`, method: 'DELETE' }),
          }),
        )
      }
      choose.mockClear()
      fireEvent.click(screen.getByRole('button', { name: 'Thao tác chương: Chapter' }))
      const chapterItem = screen.getByRole('menuitem', { name: /Xóa chương/ })
      fireEvent.click(chapterItem)
      if (blocked !== false) {
        expect(chapterItem.getAttribute('aria-disabled')).toBe('true')
        expect(choose).not.toHaveBeenCalled()
      } else {
        expect(chapterItem.getAttribute('aria-disabled')).toBeNull()
        expect(choose).toHaveBeenCalledWith(
          expect.objectContaining({
            command: expect.objectContaining({ path: `/chapters/${chapterId}`, method: 'DELETE' }),
          }),
        )
      }
    },
  )
  it('protects an unsaved create form and navigates after a successful create', async () => {
    const courseId = '10000000-0000-4000-8000-000000000001'
    const created = {
      id: courseId,
      title: 'New course',
      description: '',
      category: 'Backend',
      level: 'BEGINNER',
      status: 'DRAFT',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
      instructor: { displayName: 'Instructor' },
      instructorId: '30000000-0000-4000-8000-000000000001',
      chapterCount: 0,
      enrollmentCount: 0,
      moderationReason: null,
    }
    const mutate = vi.fn()
    mocks.useCourseCommand.mockReturnValue({ mutate, isPending: false, error: null })
    const router = createMemoryRouter(
      [
        { path: '/instructor/courses/new', element: <CreateCoursePage /> },
        { path: '/instructor/courses/:courseId/edit', element: <h1>Saved course</h1> },
        { path: '/instructor/courses', element: <h1>Course list</h1> },
      ],
      { initialEntries: ['/instructor/courses/new'] },
    )
    const { rerender } = render(<RouterProvider router={router} />)
    fireEvent.change(screen.getByLabelText('Tên khóa học'), { target: { value: 'New course' } })
    fireEvent.change(screen.getByLabelText('Danh mục'), { target: { value: 'Backend' } })
    fireEvent.click(screen.getByRole('link', { name: /Khóa học của tôi/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy' }))
    expect(screen.getByDisplayValue('New course')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khóa học' }))
    expect(mutate).toHaveBeenCalledTimes(1)
    const command = mutate.mock.calls[0]?.[0] as { after: (value: unknown) => void }
    mocks.useCourseCommand.mockReturnValue({ mutate, isPending: true, error: null })
    rerender(<RouterProvider router={router} />)
    // The actual pending-control behavior is also checked in the manual regression.
    await act(async () => {
      command.after(created)
    })
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/instructor/courses/${courseId}/edit`),
    )
  })
})
