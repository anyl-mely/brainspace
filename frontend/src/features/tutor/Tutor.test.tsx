// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'
import { getPostLoginPath } from '../auth/auth-policy'
import { question, receipt } from './tutor-data'
import { clearOwnerTurns, pendingKey, turnScope } from './pending-turn'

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
  clearOwnerTurns(id)
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const other = '10000000-0000-4000-8000-000000000002'

const route = '/app/tutor/' + other
const summary = {
  id: other,
  title: 'React',
  document: { id, title: doc.title },
  createdAt: stamp,
  updatedAt: stamp,
}
const sender = {
  id: crypto.randomUUID(),
  createdAt: stamp,
  sender: 'USER',
  body: 'Hỏi thử',
  citations: [],
  status: null,
}
const response = {
  id: crypto.randomUUID(),
  createdAt: stamp,
  sender: 'ASSISTANT',
  body: '<img src=x onerror=alert(1)>',
  status: 'answered',
  citations: [{ chunkId: crypto.randomUUID(), documentId: id, page: null, quote: 'nguyên văn' }],
}
const button = (name: string) => screen.getByRole('button', { name })
const draft = () => screen.getByLabelText('Câu hỏi') as HTMLTextAreaElement
function open(path = route) {
  const state = {
    lost: false,
    requests: [] as RequestInit[],
    read: [] as URL[],
    post: undefined as (() => Promise<Response>) | undefined,
    failHistory: false,
    older: [] as unknown[],
    items: [] as unknown[],
    role: 'STUDENT',
    other: false,
  }
  vi.stubGlobal('crypto', webcrypto)
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const current = { ...user, id: state.other ? other : id, role: state.role }
      const path = url.pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh') return ok({ user: current, accessToken: 'test' + current.id })
      if (path === '/users/me') return ok(current)
      if (state.other) return fail(401, 'UNAUTHENTICATED')
      if (init.method === 'POST') {
        state.requests.push(init)
        if (state.post) return state.post()
        state.items = [sender, response]
        return ok({ user: sender, assistant: response })
      }
      state.read.push(url)
      if (path === '/conversations') return page([summary])
      if (path === '/documents') return page([doc])
      if (path === '/documents/' + id) return ok(doc)
      if (path.endsWith('/messages')) {
        if (state.failHistory) return fail(503, 'SERVICE_UNAVAILABLE')
        const older = url.searchParams.has('before')
        return ok({
          items: older ? state.older : state.items,
          sourceAvailable: !state.lost,
          pagination: { page: 1, limit: 20, total: state.items.length + state.older.length },
          nextBefore: !older && state.older.length ? sender.id : null,
        })
      }
      if (path.endsWith('/sources/1'))
        return state.lost
          ? fail(409, 'SOURCE_UNAVAILABLE')
          : ok({
              ...response.citations[0],
              content: 'Đoạn nguyên văn',
              suggestedQuestion: 'Giải thích đoạn này trong tài liệu: “Đoạn nguyên văn”',
            })
      if (path === '/conversations/' + other)
        return ok({
          ...summary,
          document: state.lost ? null : summary.document,
          canSend: !state.lost,
        })
      return fail(404, 'NOT_FOUND')
    }),
  )
  const client = createQueryClient()
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [path] })
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { state, client, router }
}
async function attempt() {
  fireEvent.change(await screen.findByLabelText('Câu hỏi'), { target: { value: ' Hỏi thử ' } })
  fireEvent.click(button('Gửi câu hỏi'))
  await screen.findByRole('dialog')
}
it('only selects READY documents, never writes on navigation or search', async () => {
  const { state } = open('/app/tutor')
  fireEvent.click(await screen.findByRole('button', { name: /Hội thoại mới/ }))
  const field = await screen.findByLabelText('Tìm tài liệu sẵn sàng')
  fireEvent.change(field, { target: { value: 'tệp' } })
  fireEvent.submit(field.closest('form')!)
  await waitFor(() =>
    expect(
      state.read.some(
        (u) => u.searchParams.get('status') === 'READY' && u.searchParams.get('search') === 'tệp',
      ),
    ).toBe(true),
  )
  expect(state.requests).toHaveLength(0)
  expect(getPostLoginPath('INSTRUCTOR', { returnTo: route })).toBe(route)
  expect(getPostLoginPath('ADMIN', { returnTo: route })).toBe('/admin')
})
it('requires consent, escapes untrusted output, rechecks a TXT excerpt and never auto-sends a follow-up', async () => {
  const { state } = open()
  await attempt()
  fireEvent.click(button('Hủy'))
  expect(state.requests).toHaveLength(0)
  fireEvent.click(button('Gửi câu hỏi'))
  fireEvent.click(button('Đồng ý gửi'))
  const text = await screen.findByText(response.body)
  expect(text.querySelector('img')).toBeNull()
  expect(JSON.parse(String(state.requests[0]?.body))).toEqual({
    question: 'Hỏi thử',
    requestKey: expect.stringMatching(/^[a-f0-9-]{14}4/),
    confirmProviderTransfer: true,
  })
  fireEvent.click(button('Nguồn 1 · TXT · Mở đoạn gốc'))
  fireEvent.click(await screen.findByRole('button', { name: 'Giải thích đoạn này' }))
  expect(draft().value).toContain('Đoạn nguyên văn')
  expect(state.requests).toHaveLength(1)
  expect(state.read.some((u) => decodeURIComponent(u.href).includes('Hỏi thử'))).toBe(false)
})
it.each([
  [401, 'UNAUTHENTICATED', /Phiên đã hết hạn/],
  [429, 'AI_QUOTA_EXCEEDED', /hết lượt/],
  [502, 'AI_INVALID_RESPONSE', /không thể xác minh phản hồi.*chưa lưu/],
  [503, 'SERVICE_UNAVAILABLE', /tạm thời không xử lý được yêu cầu/],
  [504, 'UPSTREAM_TIMEOUT', /phản hồi quá lâu/],
] as const)(
  'does not replay a %i, keeps draft, requires explicit retry with new key',
  async (status, code, message) => {
    const { state } = open()
    state.post = async () => fail(status, code)
    await attempt()
    fireEvent.click(button('Đồng ý gửi'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(message)
    if (status >= 500) expect(alert.textContent).toMatch(/lượt hỏi mới.*hạn mức/)
    expect(draft().value.trim()).toBe('Hỏi thử')
    expect(state.requests).toHaveLength(1)
    expect(screen.queryByText(/private debug/)).toBeNull()
    state.post = undefined
    await waitFor(() => expect(button('Thử lại').hasAttribute('disabled')).toBe(false))
    fireEvent.click(button('Thử lại'))
    await screen.findByText(response.body)
    expect(state.requests).toHaveLength(2)
    expect(new Set(state.requests.map((r) => JSON.parse(String(r.body)).requestKey)).size).toBe(2)
  },
)
const checkLabel = 'Kiểm tra lại lịch sử'
const scope = turnScope(id, other)
const requestKey = (init: RequestInit) => JSON.parse(String(init.body)).requestKey as string
async function waitForPending() {
  await screen.findByRole('button', { name: checkLabel })
  await waitFor(() => expect(button(checkLabel).hasAttribute('disabled')).toBe(false))
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
}
it.each(['network', 'conflict'])(
  'F-01 keeps the original turn locked after %s across repeated reads before commit',
  async (outcome) => {
    const { state } = open()
    let release!: () => void
    const commit = new Promise<void>((resolve) => {
      release = resolve
    }).then(async () => {
      state.items = [
        { ...sender, id: await receipt(other, requestKey(state.requests[0])) },
        response,
      ]
    })
    state.post = async () => {
      if (outcome === 'conflict') return fail(409, 'CONFLICT')
      throw new TypeError('lost response')
    }
    await attempt()
    fireEvent.click(button('Đồng ý gửi'))
    await waitForPending()
    const reads = () => state.read.filter((url) => url.pathname.endsWith('/messages')).length
    expect(reads()).toBe(2)
    for (let i = 0; i < 2; i++) {
      fireEvent.submit(draft().form!)
      fireEvent.click(button(checkLabel))
      await waitForPending()
      expect(button('Gửi câu hỏi').hasAttribute('disabled')).toBe(true)
      expect(pendingKey(scope)).toBe(requestKey(state.requests[0]))
    }
    expect(reads()).toBe(4)
    release()
    await commit
    fireEvent.click(button(checkLabel))
    await screen.findByText(/Đã tìm thấy câu hỏi/)
    expect(screen.getAllByText(sender.body)).toHaveLength(1)
    expect(screen.getAllByText(response.body)).toHaveLength(1)
    expect(draft().value).toBe('')
    expect(pendingKey(scope)).toBeUndefined()
    expect(state.requests).toHaveLength(1)
  },
)
it.each([500, 201])(
  'F-01 retains an unknown %i through failed and empty reads until an older page matches',
  async (status) => {
    const { state } = open()
    await attempt()
    state.post = async () => (status === 500 ? fail(500, 'INTERNAL_ERROR') : ok({}))
    state.failHistory = true
    fireEvent.click(button('Đồng ý gửi'))
    await screen.findByText(/Gia sư tạm thời/)
    await waitForPending()
    state.failHistory = false
    fireEvent.click(button(checkLabel))
    await screen.findByText('Chưa có tin nhắn')
    await waitForPending()
    fireEvent.submit(draft().form!)
    // Identical question on the latest page, but a different receipt.
    state.items = [sender, { ...response, id: crypto.randomUUID(), body: 'Lượt khác' }]
    state.older = [{ ...sender, id: await receipt(other, requestKey(state.requests[0])) }, response]
    fireEvent.click(button(checkLabel))
    await screen.findByText('Lượt khác')
    await waitForPending()
    expect(draft().readOnly).toBe(true)
    fireEvent.click(button('Tải tin nhắn cũ hơn'))
    await screen.findByText(/Đã tìm thấy câu hỏi/)
    expect(screen.getAllByText(response.body)).toHaveLength(1)
    expect(draft().readOnly).toBe(false)
    expect(state.requests).toHaveLength(1)
  },
)
it('F-01 requires separate confirmation to abandon a conflict and an explicit send for a new turn', async () => {
  const { state } = open()
  state.post = async () => fail(409, 'CONFLICT')
  await attempt()
  fireEvent.click(button('Đồng ý gửi'))
  await waitForPending()
  fireEvent.submit(draft().form!)
  fireEvent.click(button('Bỏ theo dõi lượt này'))
  await screen.findByText(/vẫn có thể hoàn tất.*hạn mức/)
  fireEvent.click(button('Hủy'))
  expect(draft().readOnly).toBe(true)
  fireEvent.click(button('Bỏ theo dõi lượt này'))
  fireEvent.click(button('Xác nhận bỏ theo dõi'))
  expect(draft().value.trim()).toBe(sender.body)
  expect(state.requests).toHaveLength(1)
  state.post = undefined
  fireEvent.click(button('Gửi câu hỏi'))
  await screen.findByText(response.body)
  expect(new Set(state.requests.map(requestKey)).size).toBe(2)
})
it('F-01 reconciles a late 201 after navigating back before the original commit', async () => {
  const { state, router } = open()
  let finish!: (result: Response) => void
  state.post = () =>
    new Promise((resolve) => {
      finish = resolve
    })
  await attempt()
  fireEvent.click(button('Đồng ý gửi'))
  await waitFor(() => expect(state.requests).toHaveLength(1))
  fireEvent.click(screen.getByText(/Hội thoại của tôi/))
  await screen.findByRole('link', { name: 'React' })
  await router.navigate(route)
  await waitForPending()
  const submitted = { ...sender, id: await receipt(other, requestKey(state.requests[0])) }
  state.items = [submitted, response]
  finish(ok({ user: submitted, assistant: response }))
  await screen.findByText(/Đã tìm thấy câu hỏi/)
  expect(screen.getAllByText(response.body)).toHaveLength(1)
  expect(state.requests).toHaveLength(1)
  expect(pendingKey(scope)).toBeUndefined()
})
it('F-01 keeps a conflict unresolved while the source is unavailable and after recovery', async () => {
  const { state, client } = open()
  state.post = async () => fail(409, 'CONFLICT')
  await attempt()
  fireEvent.click(button('Đồng ý gửi'))
  await waitForPending()
  state.lost = true
  await client.invalidateQueries({ queryKey: ['tutor'] })
  await screen.findByText(/Lịch sử vẫn được giữ/)
  expect(screen.queryByLabelText('Câu hỏi')).toBeNull()
  state.lost = false
  await client.invalidateQueries({ queryKey: ['tutor'] })
  await screen.findByLabelText('Câu hỏi')
  await waitForPending()
  expect(draft().readOnly).toBe(true)
  expect(state.requests).toHaveLength(1)
})
it('F-01 scopes reload metadata to owner and conversation, clears on account change and never replays', async () => {
  const { state, router } = open()
  state.post = async () => fail(409, 'CONFLICT')
  await attempt()
  fireEvent.click(button('Đồng ý gửi'))
  await waitForPending()
  const key = requestKey(state.requests[0])
  expect(Object.entries(sessionStorage)).toEqual([[scope, key]])
  expect(pendingKey(turnScope(other, other))).toBeUndefined()
  expect(pendingKey(turnScope(id, id))).toBeUndefined()
  fireEvent.click(screen.getByText(/Hội thoại của tôi/))
  await screen.findByRole('link', { name: 'React' })
  await router.navigate(route)
  await waitForPending()
  expect(draft().value).toBe('')
  expect(state.requests).toHaveLength(1)
  cleanup()
  const next = open()
  await waitForPending()
  expect(draft().readOnly).toBe(true)
  await screen.findByText(/Cần xác nhận gửi/)
  next.state.other = true
  fireEvent.click(button(checkLabel))
  await waitFor(() => expect(pendingKey(scope)).toBeUndefined())
  expect(next.state.requests).toHaveLength(0)
})
it('T22 hides even a stale citation and drops the draft when the source is revoked', async () => {
  const { state, client } = open()
  state.items = [sender, response]
  await screen.findByText('“nguyên văn”')
  fireEvent.change(draft(), { target: { value: 'Riêng tư' } })
  state.lost = true
  await client.invalidateQueries({ queryKey: ['tutor'] })
  await screen.findByText(/Lịch sử vẫn được giữ/)
  expect(screen.queryByText('“nguyên văn”')).toBeNull()
  expect(screen.queryByLabelText('Câu hỏi')).toBeNull()
  expect(screen.queryByText(response.body)).toBeTruthy()
})
it('T22 invalidates an old history immediately when opening a revoked source', async () => {
  const { state } = open()
  state.items = [sender, response]
  const openQuote = await screen.findByRole('button', { name: 'Nguồn 1 · TXT · Mở đoạn gốc' })
  state.lost = true
  fireEvent.click(openQuote)
  await screen.findByText(/Lịch sử vẫn được giữ/)
  expect(screen.queryByText('“nguyên văn”')).toBeNull()
  expect(screen.queryByLabelText('Câu hỏi')).toBeNull()
})
it('validates trimmed UTF-16 and invalid escapes', () => {
  expect(question.safeParse('😀'.repeat(500)).success).toBe(true)
  for (const value of [' ', '😀'.repeat(501), '\0', String.fromCharCode(0xd800)])
    expect(question.safeParse(value).success).toBe(false)
})
