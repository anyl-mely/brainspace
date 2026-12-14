// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AuthProvider from '../auth/AuthProvider'
import { EditCoursePage } from './CourseTeachingPages'
import { privateCourseKey } from './course-hooks'
import type { Outline } from './course-data'

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const user = { id: id(1), role: 'INSTRUCTOR' as const }
const courseId = id(2)
const path = '/courses/' + courseId
const contentKey = privateCourseKey(user, path + '/content')
const moveLabel = 'Chuyển sang chương khác'
const getButton = (name: string) => screen.getByRole('button', { name })
const trigger = () => getButton('Thao tác bài học: Mảng')
const confirm = () => getButton('Chuyển bài học')
const reload = () => getButton('Tải lại chương trình')
const getTarget = () => screen.getByRole('combobox', { name: 'Chương đích' })
const getIndex = () => screen.getByRole('combobox', { name: 'Vị trí chèn' })
const choose = (value = id(4)) => fireEvent.change(getTarget(), { target: { value } })
const noContent = () => new Response(null, { status: 204 })
function pendingResponse() {
  let resolve!: (value: Response) => void
  const promise = new Promise<Response>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
beforeAll(() => {
  // jsdom has no native modal top layer. Keep the actual shared dialog and its focus logic.
  const dialog = HTMLDialogElement.prototype
  const original = { showModal: dialog.showModal, close: dialog.close }
  dialog.showModal = function () {
    this.open = true
  }
  dialog.close = function () {
    this.open = false
  }
  return () => {
    Object.assign(dialog, original)
  }
})
const failure = (status: number) =>
  Response.json(
    {
      success: false,
      error: { code: status === 401 ? 'UNAUTHENTICATED' : 'CONFLICT', message: 'fixture' },
    },
    { status },
  )
function outlineFixture(): Outline {
  return {
    id: courseId,
    title: 'Cấu trúc dữ liệu',
    status: 'DRAFT',
    canManage: true,
    total: 4,
    progress: 0,
    completedIds: [],
    chapters: [
      {
        id: id(3),
        title: 'Cơ bản',
        sortOrder: 1,
        lessons: [
          { id: id(6), title: 'Mảng', sortOrder: 2 },
          { id: id(7), title: 'Chuỗi', sortOrder: 5 },
        ],
      },
      {
        id: id(4),
        title: 'Nâng cao',
        sortOrder: 2,
        lessons: [
          { id: id(8), title: 'Cây', sortOrder: 1 },
          { id: id(9), title: 'Đồ thị', sortOrder: 2 },
        ],
      },
      { id: id(5), title: 'Bài tập', sortOrder: 3, lessons: [] },
    ],
    deletionPolicy: { blockedLessonIds: [id(6)], blockedChapterIds: [id(3)] },
  }
}
function editor(options: { owner?: boolean; data?: Outline } = {}) {
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  const data = options.data ?? outlineFixture()
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 60000 },
      mutations: { retry: 2, retryDelay: 1 },
    },
  })
  const session = {
    accessToken: 'fixture',
    user: {
      ...user,
      email: 'test@example.test',
      displayName: 'Test',
      status: 'ACTIVE',
      emailVerifiedAt: 'date',
      avatarUrl: null,
      bio: null,
      preferences: {},
      createdAt: 'date',
      updatedAt: 'date',
    },
  }
  const send = vi.fn<() => Promise<Response>>()
  const curriculum = vi.fn(async () => Response.json({ success: true, data }))
  const calls: unknown[] = []
  const reads: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const route = new URL(url).pathname.slice('/api/v1'.length)
      const ok = (result: unknown) => Response.json({ success: true, data: result })
      if (route === path + '/lessons/' + id(6) + '/move') {
        expect(init.method).toBe('PATCH')
        calls.push(JSON.parse(String(init.body)))
        return send()
      }
      reads.push(route)
      if (route === '/auth/refresh') return ok(session)
      if (route === path)
        return ok({
          id: courseId,
          title: data.title,
          status: data.status,
          category: 'CS',
          level: 'BEGINNER',
          description: '',
          createdAt: 'date',
          updatedAt: 'date',
          instructor: { displayName: 'Test' },
          instructorId: options.owner === false ? id(100) : user.id,
          chapterCount: data.chapters.length,
          enrollmentCount: 1,
          moderationReason: null,
        })
      if (route === path + '/content') return curriculum()
      if (route === '/lessons/' + id(6))
        return ok({
          id: id(6),
          courseId,
          chapterId: data.chapters.find((ch) => ch.lessons.some((row) => row.id === id(6)))!.id,
          title: 'Mảng',
          sortOrder: 2,
          markdown: '# Arrays',
          videoUrl: null,
          completed: false,
          canComplete: false,
        })
      throw new Error('Unexpected route ' + route)
    }),
  )
  const url = '/instructor/courses/' + courseId + '/edit?from=mine#outline'
  const router = createMemoryRouter(
    [
      { path: '/instructor/courses/:courseId/edit', element: <EditCoursePage /> },
      { path: '/instructor/courses', element: <p>List</p> },
    ],
    { initialEntries: ['/instructor/courses', url] },
  )
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  function apply(index = 1, target = 1) {
    const lesson = data.chapters[0].lessons.shift()!
    data.chapters[target].lessons.splice(index, 0, lesson)
    data.chapters.forEach((ch) => ch.lessons.forEach((row, i) => (row.sortOrder = i + 1)))
  }
  return { router, url, client, calls, send, reads, data, apply, curriculum }
}

async function ready() {
  await screen.findByRole('button', { name: 'Mở bài học: Mảng' })
  await act(async () => {})
}
async function open() {
  await ready()
  fireEvent.click(trigger())
  fireEvent.click(await screen.findByRole('menuitem', { name: moveLabel }))
  return screen.findByRole('dialog', { name: moveLabel })
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Move through the instructor editor and shared API client', () => {
  it('cycles Tab and Shift+Tab through the enabled controls and returns focus on Cancel', async () => {
    const f = editor()
    const keyboard = userEvent.setup()
    await open()
    expect(document.activeElement).toBe(getButton('Hủy'))
    await keyboard.tab()
    expect(document.activeElement).toBe(getTarget())
    await keyboard.selectOptions(getTarget(), id(4))
    await keyboard.tab()
    expect(document.activeElement).toBe(getIndex())
    await keyboard.tab()
    expect(document.activeElement).toBe(getButton('Hủy'))
    await keyboard.tab()
    expect(document.activeElement).toBe(confirm())
    await keyboard.tab()
    expect(document.activeElement).toBe(getTarget())
    await keyboard.tab({ shift: true })
    expect(document.activeElement).toBe(confirm())
    await keyboard.tab({ shift: true })
    await keyboard.keyboard('{Enter}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    expect(f.calls).toHaveLength(0)
  })
  it.each([409, 500])('recovers focus after %i and reload without replay', async (status) => {
    const f = editor()
    const keyboard = userEvent.setup()
    f.send.mockResolvedValueOnce(failure(status))
    const dialog = await open()
    choose()
    await keyboard.click(confirm())
    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toContain(status === 409 ? 'Hãy tải lại và xác nhận lại' : 'Chưa rõ')
    await waitFor(() => expect(document.activeElement).toBe(reload()))
    expect(confirm()).toHaveProperty('disabled', true)
    await keyboard.tab({ shift: true })
    expect(document.activeElement).toBe(getButton('Hủy'))
    await keyboard.tab()
    expect(document.activeElement).toBe(reload())
    f.data.chapters[1].title = 'Chương mới nhất'
    await keyboard.keyboard('{Enter}')
    await within(dialog).findByText(/Đã tải lại/)
    await waitFor(() => expect(document.activeElement).toBe(getTarget()))
    expect(getTarget().textContent).toContain('Chương mới nhất')
    expect(getTarget()).toHaveProperty('value', '')
    await keyboard.selectOptions(getTarget(), id(4))
    await keyboard.tab()
    expect(document.activeElement).toBe(getIndex())
    expect(f.calls).toHaveLength(1)
  })
  it('keeps focus on the live reload button after repeated failed reloads', async () => {
    const f = editor()
    const keyboard = userEvent.setup()
    f.send.mockResolvedValueOnce(failure(409))
    const dialog = await open()
    choose()
    await keyboard.click(confirm())
    await within(dialog).findByRole('alert')
    for (let attempt = 0; attempt < 2; attempt++) {
      const pending = pendingResponse()
      f.curriculum.mockReturnValueOnce(pending.promise)
      await keyboard.click(reload())
      expect(reload()).toHaveProperty('disabled', true)
      pending.resolve(failure(500))
      await waitFor(() => expect(document.activeElement).toBe(reload()))
      expect(within(dialog).getByRole('alert').textContent).toContain('Chưa tải được chương trình')
      expect(reload()).toHaveProperty('disabled', false)
      expect(dialog).toHaveProperty('open', true)
    }
    await keyboard.keyboard('{Enter}')
    await waitFor(() => expect(document.activeElement).toBe(getTarget()))
    expect(f.calls).toHaveLength(1)
  })
  it('supports menu navigation, chapter selection, empty destinations, cancel and focus restoration', async () => {
    const { calls } = editor()
    await ready()
    const keyboard = userEvent.setup()
    trigger().focus()
    await keyboard.keyboard('{ArrowDown}')
    expect(document.activeElement?.textContent).toContain('Chỉnh sửa bài học')
    expect(screen.getByRole('menuitem', { name: 'Di chuyển bài học xuống' })).toBeTruthy()
    expect(
      screen.getByRole('menuitem', { name: /Xóa bài học/ }).getAttribute('aria-disabled'),
    ).toBe('true')
    await keyboard.keyboard('{ArrowDown}{Enter}')
    const dialog = await screen.findByRole('dialog', { name: moveLabel })
    expect(dialog.textContent).toContain('Cơ bản')
    expect(dialog.textContent).toContain('Mảng')
    expect(document.activeElement).toBe(getButton('Hủy'))
    expect(within(getTarget()).queryByText(/Cơ bản/)).toBeNull()
    expect(confirm()).toHaveProperty('disabled', true)
    choose(id(5))
    expect(getIndex()).toHaveProperty('value', '0')
    expect(getIndex().textContent).toContain('Đầu chương trống')
    choose()
    expect(getIndex()).toHaveProperty('value', '2')
    fireEvent.click(getButton('Hủy'))
    expect(document.activeElement).toBe(trigger())
    expect(calls).toEqual([])
  })
  it('waits for confirmation and a real refetch, preserving URL, selection and identity-scoped cache', async () => {
    const f = editor()
    const pending = pendingResponse()
    f.send.mockReturnValueOnce(pending.promise)
    await ready()
    fireEvent.click(getButton('Mở bài học: Mảng'))
    await screen.findByDisplayValue('# Arrays')
    await open()
    choose()
    fireEvent.change(getIndex(), { target: { value: '1' } })
    fireEvent.click(confirm())
    expect(await screen.findByRole('button', { name: 'Đang xử lý…' })).toHaveProperty(
      'disabled',
      true,
    )
    expect(getButton('Hủy')).toHaveProperty('disabled', true)
    expect(f.calls).toEqual([
      {
        sourceChapterId: id(3),
        destinationChapterId: id(4),
        destinationIndex: 1,
        expectedSourceIds: [id(6), id(7)],
        expectedDestinationIds: [id(8), id(9)],
      },
    ])
    expect(f.client.getQueryData(contentKey)).toEqual(outlineFixture())
    f.apply()
    pending.resolve(noContent())
    await screen.findByText(/đã ở vị trí 2/)
    expect(f.curriculum).toHaveBeenCalledTimes(2)
    expect(f.client.getQueryData(contentKey)).toEqual(f.data)
    expect(f.reads.filter((route) => route.startsWith('/lessons/'))).toHaveLength(2)
    expect(screen.getByDisplayValue('# Arrays')).toBeTruthy()
    expect(document.activeElement).toBe(getButton('Mở bài học: Mảng'))
    const { pathname, search, hash } = f.router.state.location
    expect(pathname + search + hash).toBe(f.url)
    expect(f.calls).toHaveLength(1)
  })
  it('freezes both snapshots, reloads on conflict and requires explicit reconfirmation', async () => {
    const f = editor()
    f.send.mockResolvedValueOnce(failure(409)).mockImplementationOnce(async () => {
      f.apply(2)
      return noContent()
    })
    await open()
    f.data.chapters[1].lessons.reverse()
    await act(async () => {
      await f.client.invalidateQueries({ queryKey: contentKey })
    })
    choose()
    fireEvent.click(confirm())
    await screen.findByText(/Hãy tải lại và xác nhận lại/)
    expect(f.calls[0]).toMatchObject({ expectedDestinationIds: [id(8), id(9)] })
    expect(confirm()).toHaveProperty('disabled', true)
    fireEvent.click(getButton('Tải lại chương trình'))
    await screen.findByText(/Đã tải lại/)
    expect(f.calls).toHaveLength(1)
    expect(confirm()).toHaveProperty('disabled', true)
    choose()
    fireEvent.click(confirm())
    await screen.findByText(/đã ở vị trí 3/)
    expect(f.calls[1]).toMatchObject({ expectedDestinationIds: [id(9), id(8)] })
  })
  it.each(['timeout', 'unconfirmed 204', 'failed refetch', '401'] as const)(
    'keeps errors open without replay after %s',
    async (failureMode) => {
      const f = editor()
      await open()
      if (failureMode === 'timeout') f.send.mockRejectedValueOnce(new TypeError('network'))
      else if (failureMode === '401') f.send.mockResolvedValueOnce(failure(401))
      else f.send.mockResolvedValueOnce(noContent())
      if (failureMode === 'failed refetch') f.curriculum.mockRejectedValueOnce(new Error('offline'))
      choose(id(5))
      fireEvent.click(confirm())
      await screen.findByRole('button', { name: 'Tải lại chương trình' })
      expect(confirm()).toHaveProperty('disabled', true)
      expect(f.reads.filter((route) => route === '/auth/refresh')).toHaveLength(1)
      if (failureMode === 'timeout' || failureMode === 'failed refetch') {
        f.apply(0, 2)
        fireEvent.click(getButton('Tải lại chương trình'))
        await screen.findByText(/đã ở vị trí 1/)
      }
      expect(f.calls).toHaveLength(1)
    },
  )
  it('retains the single pending-navigation blocker during a move', async () => {
    const f = editor()
    const pending = pendingResponse()
    f.send.mockReturnValueOnce(pending.promise)
    await open()
    choose()
    fireEvent.click(confirm())
    await waitFor(() => expect(f.calls).toHaveLength(1))
    await act(async () => {
      await f.router.navigate(-1)
    })
    await screen.findByText(/Đang lưu dữ liệu/)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(getButton('Đang xử lý…')).toHaveProperty('disabled', true)
    pending.resolve(failure(409))
    await waitFor(() => expect(getButton('Hủy')).toHaveProperty('disabled', false))
    fireEvent.click(getButton('Hủy'))
    await screen.findByText(/Hãy tải lại và xác nhận lại/)
    await waitFor(() => expect(document.activeElement).toBe(reload()))
    expect(f.router.state.location.pathname).toContain('/edit')
  })
  it.each(['owner', 'manage', 'partial', 'published', 'dirty', 'full'] as const)(
    'hides move when blocked by %s',
    async (reason) => {
      const data = outlineFixture()
      if (reason === 'manage') data.canManage = false
      if (reason === 'partial') data.total++
      if (reason === 'published') data.status = 'PUBLISHED'
      if (reason === 'full') {
        data.chapters.pop()
        data.chapters[1].lessons = Array.from({ length: 200 }, (_, i) => ({
          id: id(200 + i),
          title: 'Lesson ' + i,
          sortOrder: i + 1,
        }))
        data.total = 202
      }
      editor({ owner: reason !== 'owner', data })
      await ready()
      if (reason === 'published') {
        expect(screen.queryByRole('button', { name: 'Thao tác bài học: Mảng' })).toBeNull()
        return
      }
      if (reason === 'dirty')
        fireEvent.change(screen.getByLabelText('Tên khóa học'), { target: { value: 'Chưa lưu' } })
      fireEvent.click(trigger())
      expect(screen.queryByRole('menuitem', { name: moveLabel })).toBeNull()
    },
  )
})
