// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'

import { receiptId, root } from './quiz-data'
import { authReturnState, getPostLoginPath } from '../auth/auth-policy'

const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
const id = '10000000-0000-4000-8000-000000000001'
const stamp = '2026-12-15T04:00:00.000Z'
const doc = {
  id,
  title: 'Bài học',
  originalName: 'file.txt',
  mimeType: 'text/plain',
  sizeBytes: 5,
  createdAt: stamp,
  updatedAt: stamp,
  status: 'READY',
  chunkCount: 1,
  tags: [],
  extractedText: null,
}
const user = {
  id,
  role: 'STUDENT',
  displayName: 'An',
  email: 'an@example.test',
  emailVerifiedAt: stamp,
  status: 'ACTIVE',
  avatarUrl: null,
  bio: null,
  preferences: {},
  createdAt: stamp,
  updatedAt: stamp,
}
const ok = (data: unknown) => Response.json({ success: true, data })
const page = (items: unknown[]) =>
  ok({ items, pagination: { page: 1, limit: 20, total: items.length } })
const fail = (status: number, code: string) =>
  Response.json({ success: false, error: { code, message: 'private debug data' } }, { status })
beforeAll(() => {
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
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const other = '10000000-0000-4000-8000-000000000002'

const question = {
  prompt: 'React là gì?',
  options: ['A', 'B', 'C', 'D'],
  correctIndex: 1,
  topicLabel: 'React',
  explanation: 'Lời giải riêng',
}
const preview = {
  documentId: id,
  expectedUpdatedAt: stamp,
  proof: 'a'.repeat(64),
  title: 'React',
  difficulty: 'BEGINNER',
  questions: [{ ...question, source: { sourceId: 'S1', page: null, excerpt: 'Trích đoạn riêng' } }],
}
const saved = (quizId: string, title = 'Tên riêng tư') => ({
  id: quizId,
  title,
  difficulty: 'BEGINNER',
  questionCount: 1,
  document: null,
  createdAt: stamp,
  updatedAt: stamp,
})
const detail = (quizId: string, title?: string) => ({
  ...saved(quizId, title),
  questions: [
    {
      id,
      topic: { id: other, label: question.topicLabel },
      prompt: question.prompt,
      explanation: question.explanation,
      correctIndex: 1,
      options: question.options,
    },
  ],
})
function mount(route: string) {
  const client = createQueryClient()
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [route] })
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { client, router }
}
function open(route = root + '/new') {
  const state = {
    enabled: true,
    committed: false,
    receipt: other,
    failLookup: false,
    lost: false,
    stale: false,
    conflict: false,
    deleted: false,
    failure: null as [number, string] | null,
    reads: [] as string[],
    writes: [] as { path: string; method: string; body: Record<string, unknown> }[],
    role: 'STUDENT',
    total: 0,
    failList: false,
    hold: null as Promise<void> | null,
  }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const path = url.pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh')
        return ok({ user: { ...user, role: state.role }, accessToken: 'fixture' })
      if (path === '/users/me') return ok({ ...user, role: state.role })
      if (init.method && init.method !== 'GET') {
        const body = JSON.parse(String(init.body ?? '{}'))
        state.writes.push({ path, method: init.method, body })
        if (state.hold) await state.hold
        if (state.failure) return fail(...state.failure)
        if (path.endsWith('/generate')) return ok(preview)
        if (init.method === 'PATCH') {
          if (state.conflict) return fail(409, 'CONFLICT')
          return ok(saved(other))
        }
        if (init.method === 'DELETE') {
          state.deleted = true
          return new Response(null, { status: 204 })
        }
        state.receipt = await receiptId(id, body.requestKey)
        if (state.lost) throw new TypeError()
        state.committed = true
        return ok(saved(state.receipt))
      }
      state.reads.push(path + url.search)
      if (path === '/documents') return page([doc])
      if (path === '/documents/' + id) return state.stale ? fail(404, 'NOT_FOUND') : ok(doc)
      if (path === '/topics') return page([{ id: other, label: 'Có sẵn' }])
      if (path === '/quizzes')
        return state.failList
          ? fail(503, 'SERVICE_UNAVAILABLE')
          : ok({
              items: state.total ? [saved(other)] : [],
              generationEnabled: state.enabled,
              pagination: {
                page: Number(url.searchParams.get('page') ?? 1),
                limit: 20,
                total: state.total,
              },
            })
      if (path === '/quizzes/' + state.receipt) {
        if (state.failLookup) return fail(503, 'SERVICE_UNAVAILABLE')
        if (state.committed)
          return ok(detail(state.receipt, state.conflict ? 'Phiên bản mới' : undefined))
      }
      return fail(404, 'NOT_FOUND')
    }),
  )
  return { state, ...mount(route) }
}
const btn = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(btn(name))
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
async function manual() {
  await screen.findByLabelText('Tên bài kiểm tra')
  fill('Tên bài kiểm tra', 'Tên riêng tư')
  fill('Nội dung câu hỏi', question.prompt)
  for (const v of question.options) fill('Lựa chọn ' + v, v)
  fireEvent.click(screen.getByLabelText('Đáp án đúng B'))
  fill('Lời giải', question.explanation)
  fill('Chủ đề', 'React')
}
async function choose() {
  await screen.findByLabelText('Tên bài kiểm tra')
  await waitFor(() => expect(btn('Tạo bằng AI').hasAttribute('disabled')).toBe(false))
  click('Tạo bằng AI')
  fireEvent.click(await screen.findByText('Bài học'))
  await screen.findByText('Tạo bản nháp')
  fireEvent.change(screen.getByLabelText(/Số câu hỏi/), { target: { value: '1' } })
  click('Tạo bản nháp')
}
it('accepts only registered return routes and learner roles', () => {
  for (const route of [
    root,
    root + '/new',
    root + '/' + id,
    root + '/' + id + '/edit?level=ADVANCED&page=2',
  ]) {
    for (const role of ['STUDENT', 'INSTRUCTOR'] as const)
      expect(getPostLoginPath(role, { returnTo: route })).toBe(route)
    expect(getPostLoginPath('ADMIN', { returnTo: route })).toBe('/admin')
  }
  for (const p of ['/bad/edit', '/' + id + '/attempts', '/new?ownerId=x', '/../admin'])
    expect(authReturnState({ returnTo: root + p })).toBeUndefined()
})
it('supports list retry, empty state, title, difficulty and pagination without answers', async () => {
  const { state } = open(root)
  state.failList = true
  await screen.findByText('Tải lại')
  state.failList = false
  click('Tải lại')
  await screen.findByText('Chưa có bài kiểm tra')
  state.total = 21
  fill('Tên bài kiểm tra', 'React')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'ADVANCED' } })
  click('Tìm')
  await screen.findByText('Tên riêng tư')
  click('Sau')
  await waitFor(() =>
    expect(state.reads).toContain('/quizzes?page=2&search=React&difficulty=ADVANCED'),
  )
  expect(screen.queryByText(question.explanation)).toBeNull()
})
it('keeps manual validation inline when AI is disabled and moves the selected answer with its text', async () => {
  const { state } = open()
  state.enabled = false
  await screen.findByText(/Tạo bằng AI đang tắt/)
  expect(btn('Tạo bằng AI').hasAttribute('disabled')).toBe(true)
  click('Lưu bài kiểm tra')
  await screen.findByText('Chọn một đáp án đúng.')
  expect(screen.getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true)
  await manual()
  fill('Lựa chọn D', 'ａ')
  click('Lưu bài kiểm tra')
  expect(screen.getAllByText('Lựa chọn bị trùng.')).toHaveLength(2)
  expect(state.writes).toHaveLength(0)
  fill('Lựa chọn D', 'D')
  click('Đưa lựa chọn B lên')
  click('Lưu bài kiểm tra')
  await screen.findByText('Chỉnh sửa')
  expect(state.writes[0].body.questions).toEqual([
    { ...question, options: ['B', 'A', 'C', 'D'], correctIndex: 0 },
  ])
  expect(screen.queryByText(question.explanation)).toBeNull()
  click('Xem đáp án và lời giải')
  expect(screen.getByText(question.explanation)).toBeTruthy()
  expect(btn('Bắt đầu làm bài').matches(':disabled')).toBe(false)
  expect(screen.queryByText(/Nộp bài|Điểm số/)).toBeNull()
  click('Xóa')
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Xóa bài kiểm tra'))
  await screen.findByText('Chưa có bài kiểm tra')
  expect(state.deleted).toBe(true)
})
it('caps the collection and keeps duplicate questions unsavable', async () => {
  const { state } = open()
  await manual()
  click('+ Thêm câu')
  fill('Nội dung câu hỏi', 'ＲＥＡＣＴ  là gì?')
  click('Lưu bài kiểm tra')
  expect(screen.getByText('Nội dung trùng với câu khác.')).toBeTruthy()
  for (let i = 2; i < 20; i++) fireEvent.click(screen.getByText('+ Thêm câu'))
  expect(btn('+ Thêm câu').hasAttribute('disabled')).toBe(true)
  expect(state.writes).toHaveLength(0)
})
it('keeps unsaved edits on conflict until explicit reload', async () => {
  const { state } = open(root + '/' + other + '/edit')
  state.committed = true
  await screen.findByDisplayValue('Tên riêng tư')
  fill('Tên bài kiểm tra', 'Tên mới')
  state.conflict = true
  click('Lưu thay đổi')
  await screen.findByText('Tải bản mới')
  expect(screen.getByDisplayValue('Tên mới')).toBeTruthy()
  expect(state.writes[0].body).toMatchObject({
    title: 'Tên mới',
    expectedUpdatedAt: stamp,
    questions: [{ id, topicId: other, correctIndex: 1 }],
  })
  click('Tải bản mới')
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Tải bản mới'))
  await screen.findByDisplayValue('Phiên bản mới')
  expect(state.writes).toHaveLength(1)
})
it('requires fresh consent, previews without storage, strips excerpts and uses a distinct save key', async () => {
  const { state } = open()
  await choose()
  click('Hủy')
  expect(state.writes).toHaveLength(0)
  click('Tạo bản nháp')
  click('Đồng ý gửi')
  await screen.findByText('Trích đoạn riêng')
  expect(sessionStorage.length + localStorage.length).toBe(0)
  expect(state.writes[0].body).toMatchObject({
    documentId: id,
    confirmProviderTransfer: true,
    count: 1,
    expectedUpdatedAt: stamp,
    difficulty: 'BEGINNER',
  })
  fill('Nội dung câu hỏi', 'Đã sửa')
  fireEvent.click(await screen.findByText('Có sẵn'))
  click('Xác nhận lưu bài')
  await screen.findByText('Chỉnh sửa')
  expect(state.writes[1].body).toMatchObject({
    mode: 'ai',
    proof: preview.proof,
    questions: [{ prompt: 'Đã sửa', topicId: other }],
  })
  expect(JSON.stringify(state.writes[1])).not.toContain('Trích đoạn')
  expect(state.writes[1].body.requestKey).not.toBe(state.writes[0].body.requestKey)
})
it('hides stale excerpts, keeps the draft and blocks accidental navigation', async () => {
  const { state, client } = open()
  await choose()
  click('Đồng ý gửi')
  await screen.findByText('Trích đoạn riêng')
  state.stale = true
  await act(() => client.invalidateQueries({ queryKey: ['quizzes'] }))
  await screen.findByText(/Nguồn không còn khả dụng/)
  expect(screen.queryByText('Trích đoạn riêng')).toBeNull()
  expect(btn('Xác nhận lưu bài').hasAttribute('disabled')).toBe(true)
  expect(screen.getByDisplayValue(question.explanation)).toBeTruthy()
  fireEvent.click(screen.getByText('← Bài kiểm tra'))
  await screen.findByText('Bỏ thay đổi chưa lưu?')
})
it.each([
  [502, 'AI_INVALID_RESPONSE', 'AI chưa tạo đủ'],
  [504, 'UPSTREAM_TIMEOUT', 'hết thời gian'],
  [429, 'AI_QUOTA_EXCEEDED', 'hết lượt AI'],
  [503, 'SERVICE_UNAVAILABLE', 'tạm thời'],
  [409, 'SOURCE_CHANGED', 'đã thay đổi'],
  [401, 'UNAUTHENTICATED', 'đăng nhập lại'],
] as const)('reports %i without replay or leaking diagnostics', async (status, code, copy) => {
  const { state } = open()
  await choose()
  state.failure = [status, code]
  click('Đồng ý gửi')
  await screen.findByText(new RegExp(copy))
  expect(screen.queryByText(/private debug/)).toBeNull()
  expect(state.writes).toHaveLength(1)
})
it.each([
  [429, 'RATE_LIMITED', /Quá nhiều yêu cầu/],
  [400, 'VALIDATION_ERROR', /Kiểm tra tên bài, chủ đề/],
  [409, 'SOURCE_CHANGED', /Tài liệu đã thay đổi/],
] as const)(
  'F-01 keeps an unresolved receipt after GET error, empty lookup, %i and reload',
  async (status, code, errorText) => {
    const { state } = open()
    state.lost = true
    await manual()
    click('Lưu bài kiểm tra')
    await screen.findByText('Kiểm tra kết quả')
    state.failLookup = true
    click('Kiểm tra kết quả')
    await screen.findByText(/tạm thời/)
    state.failLookup = false
    click('Kiểm tra kết quả')
    await screen.findByText(/Chưa tìm thấy bài/)
    state.failure = [status, code]
    fill('Tên bài kiểm tra', 'Đổi tên khi gửi lại')
    click('Lưu bài kiểm tra')
    // The unresolved notice also appears while receiptId() is pending, before the retry POST.
    await waitFor(() => {
      expect(state.writes).toHaveLength(2)
      expect(screen.getByText(errorText)).toBeTruthy()
      expect(btn('Kiểm tra kết quả').matches(':disabled')).toBe(false)
    })
    expect(screen.getByText(/Chưa xác định lần lưu trước/)).toBeTruthy()
    const key = state.writes[0].body.requestKey
    expect(state.writes.map((w) => w.body.requestKey)).toEqual([key, key])
    expect(Object.values(sessionStorage)).toEqual([key])
    cleanup()
    // Let the restored editor subscribe before an immediate reconciliation response.
    await act(async () => {
      mount(root + '/new')
    })
    await screen.findByText('Kiểm tra kết quả')
    state.committed = true
    click('Kiểm tra kết quả')
    await screen.findByText('Chỉnh sửa')
    expect(state.writes).toHaveLength(2)
    expect(sessionStorage.length).toBe(0)
    expect(state.reads.every((r) => !r.includes(String(key)))).toBe(true)
  },
)
it('reconciles a lost post-commit response, guards double click and does not persist content', async () => {
  const { state } = open()
  state.lost = true
  state.committed = true
  await manual()
  const save = btn('Lưu bài kiểm tra')
  fireEvent.click(save)
  fireEvent.click(save)
  await screen.findByText('Kiểm tra kết quả')
  expect(JSON.stringify(sessionStorage)).not.toContain('Tên riêng tư')
  click('Kiểm tra kết quả')
  await screen.findByText('Chỉnh sửa')
  expect(state.writes).toHaveLength(1)
})
it('discards late generation results on unmount', async () => {
  const { state } = open()
  await choose()
  let release!: () => void
  state.hold = new Promise((resolve) => {
    release = resolve
  })
  click('Đồng ý gửi')
  await screen.findByText('Dừng tạo')
  cleanup()
  state.role = 'INSTRUCTOR'
  mount(root + '/new')
  await screen.findByLabelText('Tên bài kiểm tra')
  await act(async () => {
    release()
    await state.hold
  })
  expect(screen.queryByText('Trích đoạn riêng')).toBeNull()
  expect(state.writes).toHaveLength(1)
})

it('warns when session storage is blocked but reconciles in memory', async () => {
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('blocked')
  })
  try {
    const { state } = open()
    state.lost = true
    state.committed = true
    await manual()
    click('Lưu bài kiểm tra')
    await screen.findByText(/Trình duyệt chặn lưu mã yêu cầu/)
    await screen.findByText('Kiểm tra kết quả')
    click('Kiểm tra kết quả')
    await screen.findByText('Chỉnh sửa')
    expect(state.writes).toHaveLength(1)
  } finally {
    storage.mockRestore()
  }
})
it('does not replay an aborted generation or apply its late result', async () => {
  const { state } = open()
  await choose()
  let release!: () => void
  state.hold = new Promise((resolve) => {
    release = resolve
  })
  click('Đồng ý gửi')
  await screen.findByText('Dừng tạo')
  click('Dừng tạo')
  await act(async () => {
    release()
    await state.hold
  })
  await screen.findByText(/Đã dừng/)
  expect(state.writes).toHaveLength(1)
  expect(screen.queryByText('Trích đoạn riêng')).toBeNull()
})

it('immediately hides excerpts on rejected confirmation and preserves the edited question', async () => {
  const { state } = open()
  await choose()
  click('Đồng ý gửi')
  await screen.findByText('Trích đoạn riêng')
  fill('Nội dung câu hỏi', 'Câu đã sửa')
  state.failure = [409, 'SOURCE_CHANGED']
  click('Xác nhận lưu bài')
  await screen.findByText(/Tài liệu đã thay đổi/)
  expect(screen.queryByText('Trích đoạn riêng')).toBeNull()
  expect(screen.getByDisplayValue('Câu đã sửa')).toBeTruthy()
  expect(btn('Xác nhận lưu bài').hasAttribute('disabled')).toBe(true)
  expect(sessionStorage.length).toBe(0)
})
it('rejects a response for a different count without displaying a partial preview', async () => {
  const { state } = open()
  await choose()
  click('Hủy')
  fireEvent.change(screen.getByLabelText(/Số câu hỏi/), { target: { value: '20' } })
  click('Tạo bản nháp')
  expect(within(screen.getByRole('dialog')).getByText(/Tối đa 10 lượt AI/)).toBeTruthy()
  click('Đồng ý gửi')
  await screen.findByText(/AI chưa tạo đủ/)
  expect(screen.queryByText('Trích đoạn riêng')).toBeNull()
  expect(state.writes).toHaveLength(1)
})
