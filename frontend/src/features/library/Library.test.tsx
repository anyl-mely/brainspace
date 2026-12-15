// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'
import { getPostLoginPath } from '../auth/auth-policy'
import { detail, filterParams, needsPolling } from './library-data'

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
  status: 'UPLOADED',
  chunkCount: 0,
  indexing: false,
  indexingAvailable: false,
  processingAttempts: 0,
  failureCode: null,
  canRetry: false,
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
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function open(route: string) {
  const state = {
    identity: id,
    writes: [] as RequestInit[],
    empty: true,
    unavailable: false,
    readCount: 0,
    denied: false,
    currentDoc: {
      ...doc,
      failureCode: null as string | null,
      extractedText: '<script>unsafe()</script>' as string | null,
    },
    retryRequest: undefined as (() => Promise<Response>) | undefined,
    indexRequest: undefined as (() => Promise<Response>) | undefined,
  }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const path = url.pathname.slice('/api/v1'.length)
      const current = { ...user, id: state.identity }
      if (path === '/auth/refresh')
        return ok({ user: current, accessToken: 'test' + state.identity })
      if (path === '/users/me') return ok(current)
      if (new Headers(init.headers).get('Authorization') !== 'Bearer test' + state.identity)
        return fail(401, 'UNAUTHENTICATED')
      if (path === '/tags') return page([])
      if (path.endsWith('/download')) return ok({ grant: 'secret', expiresAt: stamp })
      if (init.method === 'POST') {
        state.writes.push(init)
        if (path === '/documents/' + id + '/index' && state.indexRequest)
          return state.indexRequest()
        if (path === '/documents/' + id + '/retry' && state.retryRequest)
          return state.retryRequest()
        if (path.endsWith('/content')) return fail(409, 'GRANT_EXPIRED')
        if (state.unavailable) return fail(503, 'STORAGE_UNAVAILABLE')
        return ok(doc)
      }
      if (path === '/documents') {
        state.readCount++
        return page(state.empty ? [] : [state.currentDoc])
      }
      if (path === '/documents/' + id && !state.denied) return ok(state.currentDoc)
      return fail(404, 'NOT_FOUND')
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [route] })
  const client = createQueryClient()
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { state, router, client }
}
it('accepts only known filters and safe library return paths', () => {
  const filters =
    'search=React&threshold=3&tagId=' + id + '&type=pdf&status=DELETING&page=-1&ownerId=abc'
  expect(filterParams(new URLSearchParams(filters)).toString()).toBe(
    'search=React&type=pdf&tagId=' + id,
  )
  const target = '/app/library/' + id + '?tagId=' + id + '&type=txt'
  expect(getPostLoginPath('STUDENT', { returnTo: target })).toBe(target)
})
it('clears document data when a refresh switches the authenticated account', async () => {
  const { state, router, client } = open('/app/library/' + id)
  await screen.findByText('<script>unsafe()</script>')
  await act(() => router.navigate('/app/library/tags'))
  state.identity = '10000000-0000-4000-8000-000000000002'
  await act(() => router.navigate('/app/library'))
  await screen.findByText('Thư viện của bạn còn trống')
  expect(client.getQueryCache().findAll({ queryKey: ['library', id] })).toHaveLength(0)
  expect(screen.queryByText(doc.title)).toBeNull()
})
it('handles empty, filtered and scoped list data', async () => {
  const { state, client } = open('/app/library')
  await screen.findByText('Thư viện của bạn còn trống')
  state.empty = false
  fireEvent.change(screen.getByLabelText('Tìm theo tiêu đề'), { target: { value: 'Bài' } })
  fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))
  const item = await screen.findByRole('link', { name: /Bài học/ })
  expect(item.getAttribute('href')).toContain('?search=')
  expect(client.getQueryCache().findAll({ queryKey: ['library', id, 'STUDENT'] })).toHaveLength(3)
  expect(state.readCount).toBe(2)
})
it('checks local selection and keeps a failed multipart upload available for retry', async () => {
  const { state } = open('/app/library/upload')
  state.unavailable = true
  const file = await screen.findByLabelText('Chọn tệp')
  fireEvent.change(file, { target: { files: [new File(['abc'], 'bad.exe')] } })
  expect((await screen.findByRole('alert')).textContent).toContain('PDF')
  fireEvent.change(file, {
    target: { files: [new File(['hello'], 'file.txt', { type: 'text/plain' })] },
  })
  const submit = screen.getByRole('button', { name: 'Tải lên' })
  fireEvent.click(submit)
  await screen.findByText(/Tạm thời không thể xử lý tệp/)
  expect(state.writes).toHaveLength(1)
  expect((state.writes[0]?.body as FormData).get('title')).toBe('file')
  expect(new Headers(state.writes[0]?.headers).has('Content-Type')).toBe(false)
  state.unavailable = false
  fireEvent.click(submit)
  await screen.findByText(/UPLOADED/)
  expect(state.writes).toHaveLength(2)
})
it('escapes extracted text, handles expired grants without putting them in URLs', async () => {
  const { state } = open('/app/library/' + id)
  await screen.findByText('<script>unsafe()</script>')
  expect(document.querySelector('main script')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Tải xuống' }))
  await screen.findByText(/Quyền tải đã hết hạn/)
  expect(state.writes[0]?.body).toBe('{"grant":"secret"}')
  expect(screen.queryByText('private debug data')).toBeNull()
})
it('hides details on denial and does not leak raw errors', async () => {
  const { state } = open('/app/library/' + id)
  state.denied = true
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Không tìm thấy'))
  expect(screen.queryByText(doc.title)).toBeNull()
})
it('polls queued and active processing only', () => {
  expect(
    needsPolling(detail.parse({ ...doc, status: 'PROCESSING', chunkCount: 2, indexing: true })),
  ).toBe(true)
  for (const [status, chunkCount, expected] of [
    ['UPLOADED', 0, true],
    ['PROCESSING', 0, true],
    ['PROCESSING', 1, false],
    ['FAILED', 0, false],
    ['FAILED', 1, false],
    ['READY', 1, false],
  ] as const) {
    expect(needsPolling(detail.parse({ ...doc, status, chunkCount }))).toBe(expected)
  }
})
it('keeps extracted text and file actions when AI is unavailable', async () => {
  const { state } = open('/app/library/' + id)
  Object.assign(state.currentDoc, { status: 'PROCESSING', chunkCount: 2 })
  await screen.findByText(/AI hiện không khả dụng/)
  expect(screen.queryByRole('button', { name: 'Lập chỉ mục AI' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Tải xuống' })).toBeTruthy()
  expect(screen.getByText('<script>unsafe()</script>')).toBeTruthy()
  expect(state.writes).toHaveLength(0)
})
it('F-01 shows shared capacity refusal as waiting without retry or polling', async () => {
  const { state } = open('/app/library/' + id)
  Object.assign(state.currentDoc, {
    status: 'PROCESSING',
    chunkCount: 2,
    indexingAvailable: true,
    indexingBusy: true,
  })
  await screen.findByText(/AI đang bận/)
  expect(screen.getByRole('button', { name: 'Lập chỉ mục AI' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
  expect(needsPolling(detail.parse(state.currentDoc))).toBe(false)
  expect(state.writes).toHaveLength(0)
})

it('F-03 discards an open confirmation when a refetch replaces the document revision', async () => {
  const { state, client } = open('/app/library/' + id)
  Object.assign(state.currentDoc, { status: 'PROCESSING', chunkCount: 1, indexingAvailable: true })
  fireEvent.click(await screen.findByRole('button', { name: 'Lập chỉ mục AI' }))
  expect(screen.getByRole('dialog').textContent).toContain(doc.title)
  const changed = '2026-12-15T04:01:00.000Z'
  Object.assign(state.currentDoc, { title: 'Phiên bản mới', updatedAt: changed })
  await act(() => client.invalidateQueries({ queryKey: ['library', id, 'STUDENT'] }))
  await screen.findByRole('heading', { name: 'Phiên bản mới' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(state.writes).toHaveLength(0)
  state.indexRequest = async () => {
    state.currentDoc.updatedAt = '2026-12-15T04:02:00.000Z'
    return fail(409, 'INDEX_NOT_AVAILABLE')
  }
  fireEvent.click(screen.getByRole('button', { name: 'Lập chỉ mục AI' }))
  fireEvent.click(screen.getByRole('button', { name: 'Đồng ý gửi' }))
  await screen.findByText(/Tài liệu đã thay đổi/)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(state.writes).toHaveLength(1)
  expect(state.writes[0]?.body).toBe(
    JSON.stringify({ confirmProviderTransfer: true, expectedUpdatedAt: changed }),
  )
})

it('R-01 explains a source conflict and keeps the original download available', async () => {
  const { state } = open('/app/library/' + id)
  Object.assign(state.currentDoc, { status: 'PROCESSING', chunkCount: 1, indexingAvailable: true })
  state.indexRequest = async () => fail(409, 'INDEX_SOURCE_INVALID')
  fireEvent.click(await screen.findByRole('button', { name: 'Lập chỉ mục AI' }))
  fireEvent.click(screen.getByRole('button', { name: 'Đồng ý gửi' }))
  await screen.findByText('Văn bản và các đoạn trích không khớp. Bạn vẫn có thể tải tệp gốc.')
  expect(screen.getByRole('button', { name: 'Tải xuống' })).toBeTruthy()
  expect(screen.queryByText('Đã sẵn sàng')).toBeNull()
  expect(screen.queryByText(/private debug/)).toBeNull()
  expect(state.writes).toHaveLength(1)
})

it('requires consent, sends no content, handles errors once and waits for real READY', async () => {
  const { state, client } = open('/app/library/' + id)
  Object.assign(state.currentDoc, { status: 'PROCESSING', chunkCount: 1, indexingAvailable: true })
  const start = await screen.findByRole('button', { name: 'Lập chỉ mục AI' })
  fireEvent.click(start)
  expect(screen.getByRole('dialog').textContent).toContain('Không gửi dữ liệu cá nhân')
  fireEvent.click(screen.getByRole('button', { name: 'Hủy' }))
  expect(state.writes).toHaveLength(0)
  state.indexRequest = async () => fail(503, 'AI_UNAVAILABLE')
  fireEvent.click(start)
  fireEvent.click(screen.getByRole('button', { name: 'Đồng ý gửi' }))
  await screen.findByText(/AI hiện không khả dụng/)
  expect(state.writes).toHaveLength(1)
  expect(state.writes[0]?.body).toBe(
    JSON.stringify({ confirmProviderTransfer: true, expectedUpdatedAt: stamp }),
  )
  expect(screen.queryByText(/private debug/)).toBeNull()
  let release!: () => void
  state.indexRequest = async () => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    state.currentDoc.indexing = true
    return Response.json({ success: true, data: { id, status: 'PROCESSING' } }, { status: 202 })
  }
  fireEvent.click(start)
  fireEvent.click(screen.getByRole('button', { name: 'Đồng ý gửi' }))
  await waitFor(() => expect(state.writes).toHaveLength(2))
  expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true)
  release()
  await screen.findByText('Đang lập chỉ mục AI')
  expect(screen.queryByText('Đã sẵn sàng')).toBeNull()
  Object.assign(state.currentDoc, { status: 'READY', indexing: false })
  await act(() => client.invalidateQueries({ queryKey: ['library', id, 'STUDENT'] }))
  await screen.findByText('Đã sẵn sàng')
  expect(state.writes).toHaveLength(2)
})
it('explains scan failure, disables pending retry, and refreshes list and detail after 202', async () => {
  const { state, client, router } = open('/app/library')
  state.empty = false
  state.currentDoc = {
    ...doc,
    status: 'FAILED',
    failureCode: 'UNSUPPORTED_SCANNED_PDF',
    canRetry: true,
    processingAttempts: 1,
  }
  await screen.findByRole('link', { name: /Xử lý thất bại/ })
  await act(() => router.navigate('/app/library/' + id))
  await screen.findByText(/Không tìm thấy văn bản trong PDF/)
  let release!: () => void
  state.retryRequest = async () => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    state.currentDoc = { ...doc, status: 'PROCESSING', processingAttempts: 2 }
    return Response.json({ success: true, data: state.currentDoc }, { status: 202 })
  }
  const retry = screen.getByRole('button', { name: 'Thử lại' }) as HTMLButtonElement
  fireEvent.click(retry)
  await waitFor(() => expect(retry.disabled).toBe(true))
  fireEvent.click(retry)
  expect(state.writes).toHaveLength(1)
  expect(state.writes[0]?.body).toBeNull()
  release()
  await screen.findByText('Đang trích xuất')
  expect(client.getQueryState(['library', id, 'STUDENT', '/documents'])?.isInvalidated).toBe(true)
  state.currentDoc = { ...state.currentDoc, chunkCount: 1, extractedText: 'Nội dung' }
  await act(() => router.navigate('/app/library'))
  await screen.findByRole('link', { name: /Đã trích xuất, chờ lập chỉ mục/ })
})
it('never auto-retries a failed mutation, retains downloads and hides retry at the limit', async () => {
  const { state, client } = open('/app/library/' + id)
  state.currentDoc = {
    ...doc,
    status: 'FAILED',
    failureCode: 'PROCESSING_TIMEOUT',
    canRetry: true,
    processingAttempts: 2,
  }
  state.retryRequest = async () => fail(503, 'STORAGE_UNAVAILABLE')
  fireEvent.click(await screen.findByRole('button', { name: 'Thử lại' }))
  await screen.findByText(/Tạm thời không thể xử lý tệp/)
  expect(state.writes).toHaveLength(1)
  expect(screen.queryByText(/private debug/)).toBeNull()
  state.currentDoc = { ...state.currentDoc, canRetry: false, processingAttempts: 3 }
  await act(() => client.invalidateQueries({ queryKey: ['library', id] }))
  await screen.findByText(/Đã hết lượt xử lý/)
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Tải xuống' })).toBeTruthy()
})
