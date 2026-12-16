// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'

import { receiptId, payload, root, type Card } from './flashcard-data'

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
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const other = '10000000-0000-4000-8000-000000000002'
const card = {
  front: 'Câu hỏi',
  back: '<img src=x onerror=alert(1)>',
  topicLabel: 'React',
  source: { sourceId: 'S1', page: 2, excerpt: 'Đoạn gốc' },
}
const preview = {
  title: 'React',
  documentId: id,
  expectedUpdatedAt: stamp,
  proof: 'a'.repeat(64),
  cards: [card],
}
const button = (name: string) => screen.getByRole('button', { name })
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
function open(enabled = true, parent?: string) {
  const state = {
    enabled,
    lost: false,
    malformed: false,
    wrong: false,
    saveError: null as [number, string] | null,
    failLookup: false,
    cards: [] as Card[],
    changed: false,
    invalid: false,
    posts: [] as RequestInit[],
    keys: [] as string[],
    receipt: '',
    reads: [] as string[],
  }
  const saved = () => ({
    id: state.receipt,
    title: 'React',
    createdAt: stamp,
    updatedAt: stamp,
    cardCount: 1,
    document: null,
  })
  vi.stubGlobal('crypto', webcrypto)
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const path = url.pathname.slice('/api/v1'.length)
      if (path === '/auth/refresh') return ok({ user, accessToken: 'fixture' })
      if (path === '/users/me') return ok(user)
      if (init.method === 'POST') {
        state.posts.push(init)
        const data = JSON.parse(String(init.body))
        state.keys.push(data.requestKey)
        if (path.endsWith('/generate')) {
          if (state.invalid) return fail(502, 'AI_INVALID_RESPONSE')
          if (state.wrong) return ok({ ...preview, documentId: other })
          return ok(preview)
        }
        if (state.saveError) return fail(...state.saveError)
        state.receipt = await receiptId(id, data.requestKey, parent)
        if (state.lost) throw new TypeError()
        if (state.malformed) return Response.json({ success: true, data: {} }, { status: 201 })
        return ok(saved())
      }
      state.reads.push(input)
      if (state.failLookup && url.searchParams.has('receiptId')) return fail(503, 'UNAVAILABLE')
      if (path === '/documents') return page([doc])
      if (path === '/documents/' + id) return state.changed ? fail(404, 'NOT_FOUND') : ok(doc)
      if (path === '/topics') return page([{ id: other, label: 'Chủ đề cũ' }])
      if (path === '/flashcard-decks')
        return ok({
          generationEnabled: state.enabled,
          items:
            state.receipt && url.searchParams.get('receiptId') === state.receipt ? [saved()] : [],
          pagination: { page: 1, limit: 20, total: state.receipt ? 1 : 0 },
        })
      if (parent && path === '/flashcard-decks/' + parent) {
        const filter = url.searchParams.get('receiptId')
        const created =
          state.receipt && (!filter || filter === state.receipt)
            ? [
                {
                  id: state.receipt,
                  front: 'Mặt trước đã lưu',
                  back: 'Mặt sau',
                  topic: { id, label: 'React' },
                  updatedAt: stamp,
                },
              ]
            : []
        const all = filter ? created : [...state.cards, ...created]
        const current = Number(url.searchParams.get('page') ?? 1)
        return ok({
          ...saved(),
          id: parent,
          document: state.changed ? null : { id, title: doc.title },
          cards: all.slice(20 * (current - 1), 20 * current),
          cardCount: all.length,
          pagination: { page: current, limit: 20, total: all.length },
        })
      }
      if (path === '/flashcard-decks/' + state.receipt)
        return ok({ ...saved(), cards: [], pagination: { page: 1, limit: 20, total: 0 } })
      return fail(404, 'NOT_FOUND')
    }),
  )
  return { state, ...mount(parent) }
}
function mount(parent?: string) {
  const client = createQueryClient()
  const router = createMemoryRouter(createAppRoutes(), {
    initialEntries: [root + '/' + (parent ?? 'new')],
  })
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { client, router }
}
function openCards(count = 2) {
  const harness = open(false, other)
  harness.state.cards = Array.from({ length: count }, (_, i) => ({
    id: webcrypto.randomUUID(),
    front: 'Câu hỏi ' + (i + 1),
    back: 'Đáp án ' + (i + 1),
    topic: { id, label: 'React' },
    updatedAt: stamp,
  }))
  return harness
}
const face = (number: number) =>
  screen.getByRole('button', { name: new RegExp('^Lật thẻ ' + number + ' ·') })
it('renders only the current side and flips each card independently without writing', async () => {
  const { state } = openCards()
  await screen.findByText('Câu hỏi 1')
  expect(screen.queryByText(/Đáp án/)).toBeNull()
  fireEvent.click(screen.getByText('Câu hỏi 1'))
  expect(screen.getByText('Đáp án 1')).toBeTruthy()
  expect(screen.queryByText('Câu hỏi 1')).toBeNull()
  expect(screen.getByText('Câu hỏi 2')).toBeTruthy()
  fireEvent.click(within(face(2)).getByText('Lật thẻ'))
  expect(screen.getByText('Đáp án 2')).toBeTruthy()
  fireEvent.click(face(1))
  expect(screen.getByText('Câu hỏi 1')).toBeTruthy()
  expect(screen.getByText('Đáp án 2')).toBeTruthy()
  expect(state.posts).toHaveLength(0)
  expect(sessionStorage.length).toBe(0)
})
it('keeps the current face through a source refresh and delete cancellation', async () => {
  const { state, client } = openCards()
  await screen.findByText('Câu hỏi 1')
  expect(screen.getByRole('link', { name: /Tài liệu nguồn Bài học/ }).getAttribute('href')).toBe(
    '/app/library/' + id,
  )
  fireEvent.click(face(1))
  const first = within(screen.getByRole('article', { name: 'Thẻ 1' }))
  fireEvent.click(first.getByRole('button', { name: 'Xóa thẻ' }))
  await screen.findByRole('dialog', { name: 'Xóa thẻ?' })
  expect(first.getByText('Đáp án 1')).toBeTruthy()
  fireEvent.click(button('Hủy'))
  state.changed = true
  await act(() => client.invalidateQueries({ queryKey: ['flashcards'] }))
  await screen.findByText('Không có nguồn liên kết')
  expect(screen.queryByRole('link', { name: /Tài liệu nguồn/ })).toBeNull()
  expect(first.getByText('Đáp án 1')).toBeTruthy()
  expect(state.posts).toHaveLength(0)
})
it('never transfers a revealed answer to another page or another deck', async () => {
  const { router, state } = openCards(21)
  await screen.findByText('Câu hỏi 1')
  fireEvent.click(face(1))
  fireEvent.click(button('Sau'))
  await screen.findByText('Câu hỏi 21')
  expect(screen.queryByText(/Đáp án/)).toBeNull()
  fireEvent.click(face(21))
  expect(screen.getByText('Đáp án 21')).toBeTruthy()
  fireEvent.click(button('Trước'))
  await screen.findByText('Câu hỏi 1')
  expect(screen.queryByText(/Đáp án/)).toBeNull()
  fireEvent.click(face(1))
  state.receipt = id
  await act(() => router.navigate(root + '/' + id))
  await screen.findByText('Chưa có thẻ trên trang này')
  expect(screen.queryByText(/Đáp án/)).toBeNull()
  await act(() => router.navigate(root + '/' + other))
  await screen.findByText('Câu hỏi 1')
  expect(screen.queryByText(/Đáp án/)).toBeNull()
})
async function choose() {
  await screen.findByText('Tạo bằng AI')
  await waitFor(() => expect(button('Tạo bằng AI').hasAttribute('disabled')).toBe(false))
  fireEvent.click(button('Tạo bằng AI'))
  fireEvent.click(await screen.findByText('Bài học'))
  await screen.findByLabelText(/Số thẻ/)
  fill('Số thẻ (1–50)', '1')
  fireEvent.click(button('Tạo bản nháp'))
  await screen.findByRole('dialog')
}
async function generate() {
  await choose()
  fireEvent.click(button('Đồng ý gửi'))
  await screen.findByText('Xem trước bộ thẻ')
}
it('keeps manual mode and validates fields when the flag is off', async () => {
  const { state } = open(false)
  await screen.findByText(/Tạo thẻ bằng AI đang tắt/)
  expect(button('Tạo bằng AI').hasAttribute('disabled')).toBe(true)
  fireEvent.click(button('+ Thêm thẻ'))
  fireEvent.click(button('Lưu bộ thẻ'))
  await screen.findByText(/Hãy hoàn tất thẻ/)
  expect(state.posts).toHaveLength(0)
})
it('cancels consent with zero calls and rejects an invalid response without replay', async () => {
  const { state } = open()
  await choose()
  fireEvent.click(button('Hủy'))
  expect(state.posts).toHaveLength(0)
  state.invalid = true
  fireEvent.click(button('Tạo bản nháp'))
  fireEvent.click(button('Đồng ý gửi'))
  await screen.findByText(/Không nhận được đủ thẻ/)
  expect(screen.queryByText(/private debug/)).toBeNull()
  expect(state.posts).toHaveLength(1)
  expect(JSON.parse(String(state.posts[0].body))).toEqual({
    count: 1,
    confirmProviderTransfer: true,
    documentId: id,
    expectedUpdatedAt: stamp,
    requestKey: state.keys[0],
  })
})
it('withholds a response for the wrong source', async () => {
  const { state } = open()
  state.wrong = true
  await choose()
  fireEvent.click(button('Đồng ý gửi'))
  await screen.findByRole('alert')
  expect(screen.queryByText('Đoạn gốc')).toBeNull()
  expect(state.posts).toHaveLength(1)
})
it('keeps edits on failed confirmation, strips source metadata, hides stale excerpts, blocks navigation', async () => {
  const { client, state } = open()
  await generate()
  expect(document.querySelector('img[src=x]')).toBeNull()
  fill('Mặt trước', 'Đã sửa')
  fireEvent.click(await screen.findByRole('button', { name: 'Chủ đề cũ' }))
  state.saveError = [400, 'VALIDATION_ERROR']
  fireEvent.click(button('Xác nhận lưu bộ thẻ'))
  await screen.findByText(/Kiểm tra tên bộ thẻ, nội dung/)
  expect(sessionStorage.length).toBe(0)
  expect(state.posts).toHaveLength(2)
  expect(JSON.parse(String(state.posts[1].body)).cards).toEqual([
    { front: 'Đã sửa', back: card.back, topicId: other },
  ])
  expect((screen.getByLabelText('Mặt trước') as HTMLTextAreaElement).value).toBe('Đã sửa')
  state.changed = true
  await act(() => client.invalidateQueries({ queryKey: ['flashcards'] }))
  await screen.findByText(/Đã ẩn đoạn nguồn/)
  expect(screen.queryByText('Đoạn gốc')).toBeNull()
  expect(button('Xác nhận lưu bộ thẻ').hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByText('← Thẻ ghi nhớ'))
  await screen.findByText('Bỏ thay đổi chưa lưu?')
})
it.each(['lost', 'malformed'] as const)(
  'reconciles a %s create response with a GET receipt, never replays POST',
  async (failure) => {
    const { state, router } = open(false)
    await screen.findByText(/Tạo thẻ bằng AI đang tắt/)
    state[failure] = true
    fill('Tên bộ thẻ', 'Tên riêng tư')
    fireEvent.click(button('Lưu bộ thẻ'))
    fireEvent.click(button('Lưu bộ thẻ'))
    await screen.findByText('Kiểm tra kết quả')
    expect(state.posts).toHaveLength(1)
    expect(JSON.stringify(sessionStorage)).not.toContain('Tên riêng tư')
    fireEvent.click(button('Kiểm tra kết quả'))
    await waitFor(() => expect(router.state.location.pathname).toBe(root + '/' + state.receipt))
    expect(state.posts).toHaveLength(1)
    expect(state.reads.every((url) => !url.includes(state.keys[0]))).toBe(true)
  },
)
it('links a READY document manually with AI off and reuses the key after an inconclusive receipt lookup', async () => {
  const { state, router } = open(false)
  await screen.findByText(/Tạo thẻ bằng AI đang tắt/)
  fireEvent.click(button('Liên kết tài liệu (tùy chọn)'))
  fireEvent.click(await screen.findByText('Bài học'))
  await screen.findByText(/Tài liệu liên kết/)
  fill('Tên bộ thẻ', 'Thủ công')
  state.lost = true
  fireEvent.click(button('Lưu bộ thẻ'))
  await screen.findByText('Kiểm tra kết quả')
  expect(JSON.parse(String(state.posts[0].body))).toEqual({
    mode: 'manual',
    title: 'Thủ công',
    documentId: id,
    cards: [],
    requestKey: state.keys[0],
  })
  state.receipt = ''
  fireEvent.click(button('Kiểm tra kết quả'))
  await screen.findByText(/Chưa tìm thấy bản ghi/)
  expect(state.keys).toHaveLength(1)
  state.lost = false
  fireEvent.click(button('Lưu bộ thẻ'))
  await waitFor(() => expect(router.state.location.pathname).toBe(root + '/' + state.receipt))
  expect(state.keys).toEqual([state.keys[0], state.keys[0]])
})
it.each([
  ['deck', 429, 'RATE_LIMITED'],
  ['card', 429, 'RATE_LIMITED'],
  ['deck', 400, 'VALIDATION_ERROR'],
  ['card', 404, 'NOT_FOUND'],
  ['deck', 409, 'SOURCE_CHANGED'],
  ['deck', 409, 'INDEX_NOT_READY'],
] as const)(
  'recovers a delayed %s create after empty GET, %i %s and reload',
  async (kind, status, code) => {
    const parent = kind === 'card' ? other : undefined
    const storageKey = JSON.stringify(['flashcards', id, user.role, parent, 'create'])
    const { state } = open(false, parent)
    const save = parent ? 'Lưu thẻ' : 'Lưu bộ thẻ'
    if (parent) {
      fireEvent.click(await screen.findByRole('button', { name: 'Thêm thẻ' }))
      fill('Mặt trước', 'Mặt trước riêng tư')
      fill('Mặt sau', 'Mặt sau riêng tư')
      fill('Chủ đề', 'Chủ đề riêng tư')
    } else {
      await screen.findByLabelText('Tên bộ thẻ')
      fill('Tên bộ thẻ', 'Tên riêng tư')
    }
    state.lost = true
    fireEvent.click(button(save))
    await screen.findByText('Kiểm tra kết quả')
    const key = state.keys[0]
    const delayed = state.receipt
    state.receipt = ''
    fireEvent.click(button('Kiểm tra kết quả'))
    await screen.findByText(/Chưa tìm thấy bản ghi/)
    expect(sessionStorage.getItem(storageKey)).toBe(key)
    state.lost = false
    state.saveError = [status, code]
    fireEvent.click(button(save))
    await screen.findByRole('alert')
    await waitFor(() => expect(button('Kiểm tra kết quả').matches(':disabled')).toBe(false))
    expect(state.keys).toEqual([key, key])
    expect(sessionStorage.getItem(storageKey)).toBe(key)
    expect(sessionStorage.length).toBe(1)
    expect(screen.queryByText(/private debug/)).toBeNull()
    if (status === 429) expect(screen.getByText(/Có quá nhiều yêu cầu/)).toBeTruthy()

    cleanup()
    const { router } = mount(parent)
    await screen.findByText('Kiểm tra kết quả')
    expect(button(parent ? 'Thêm thẻ' : save).matches(':disabled')).toBe(true)
    fireEvent.click(button('Kiểm tra kết quả'))
    await screen.findByText(/Chưa tìm thấy bản ghi/)
    expect(sessionStorage.getItem(storageKey)).toBe(key)
    // The original transaction completes only after reload and a second empty GET.
    state.receipt = delayed
    fireEvent.click(button('Kiểm tra kết quả'))
    if (parent) await screen.findByText('Mặt trước đã lưu')
    else await waitFor(() => expect(router.state.location.pathname).toBe(root + '/' + delayed))
    expect(sessionStorage.getItem(storageKey)).toBeNull()
    expect(state.keys).toEqual([key, key])
    const lookups = state.reads.filter((url) => url.includes('receiptId='))
    expect(lookups.map((url) => new URL(url).searchParams.get('receiptId'))).toEqual([
      delayed,
      delayed,
      delayed,
    ])
  },
)
it('keeps a restored key through a failed lookup and repeated refusals until a matching POST succeeds', async () => {
  const storageKey = JSON.stringify(['flashcards', id, user.role, null, 'create'])
  sessionStorage.setItem(storageKey, other)
  const { state, router } = open(false)
  state.failLookup = true
  fireEvent.click(await screen.findByText('Kiểm tra kết quả'))
  await screen.findByText(/Dịch vụ tạm thời không khả dụng/)
  expect(button('Lưu bộ thẻ').matches(':disabled')).toBe(true)
  expect(sessionStorage.getItem(storageKey)).toBe(other)
  state.failLookup = false
  for (const status of [429, 400]) {
    fireEvent.click(button('Kiểm tra kết quả'))
    await screen.findByText(/Chưa tìm thấy bản ghi/)
    fill('Tên bộ thẻ', 'Tên riêng tư')
    state.saveError = status === 429 ? [429, 'RATE_LIMITED'] : [400, 'VALIDATION_ERROR']
    fireEvent.click(button('Lưu bộ thẻ'))
    await screen.findByText(status === 429 ? /Có quá nhiều yêu cầu/ : /Kiểm tra tên bộ thẻ/)
    expect(sessionStorage.getItem(storageKey)).toBe(other)
    expect(button('Lưu bộ thẻ').matches(':disabled')).toBe(true)
  }
  state.saveError = null
  fireEvent.click(button('Kiểm tra kết quả'))
  await screen.findByText(/Chưa tìm thấy bản ghi/)
  fireEvent.click(button('Lưu bộ thẻ'))
  await waitFor(() => expect(router.state.location.pathname).toBe(root + '/' + state.receipt))
  expect(state.keys).toEqual([other, other, other])
  expect(sessionStorage.getItem(storageKey)).toBeNull()
})
it('scopes receipt IDs, drops model fields and validates Unicode before sending', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const a = await receiptId(id, id)
  expect(await receiptId(other, id)).not.toBe(a)
  expect(await receiptId(id, id, other)).not.toBe(a)
  expect(payload(card)).toEqual({ front: card.front, back: card.back, topicLabel: card.topicLabel })
  expect(() => payload({ ...card, back: '\ud800' })).toThrow()
  expect(() => payload({ ...card, front: 'x'.repeat(501) })).toThrow()
})
