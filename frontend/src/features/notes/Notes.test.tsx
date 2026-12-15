// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'
import { getPostLoginPath } from '../auth/auth-policy'
import userEvent from '@testing-library/user-event'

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

const other = '10000000-0000-4000-8000-000000000002'
const noteId = '10000000-0000-4000-8000-000000000003'
const list = '/app/notes'
const item = {
  id: noteId,
  title: 'Dữ liệu riêng',
  markdown: 'Bản ghi gốc',
  createdAt: stamp,
  updatedAt: stamp,
  document: { id, title: doc.title },
  documentId: id,
}
const button = (name: string) => screen.getByRole('button', { name })
const source = () => screen.getByLabelText('Nội dung Markdown') as HTMLTextAreaElement
function open(route = list) {
  const state = {
    identity: id,
    role: 'STUDENT',
    writes: [] as RequestInit[],
    notes: [item] as unknown[],
    readError: false,
    writeError: 0,
    sessionChecks: 0,
    docError: false,
    pending: Promise.resolve(),
    extra: false,
  }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const url = new URL(input)
      const path = url.pathname.slice('/api/v1'.length)
      const current = { ...user, id: state.identity, role: state.role }
      if (path === '/auth/refresh')
        return ok({ user: current, accessToken: 'test' + state.identity + state.role })
      if (path === '/users/me') return ok(current)
      if (
        new Headers(init.headers).get('Authorization') !==
        'Bearer test' + state.identity + state.role
      )
        return fail(401, 'UNAUTHENTICATED')
      const second = url.searchParams.get('page') === '2'
      if (path === '/auth/session') {
        state.sessionChecks++
        return ok({ id: current.id, role: current.role })
      }
      if (path === '/documents') {
        if (state.docError) return fail(400, 'VALIDATION_ERROR')
        if (state.extra)
          return ok({
            items: second ? [{ ...doc, id: other, title: 'Trang sau' }] : [doc],
            pagination: { page: second ? 2 : 1, limit: 100, total: 101 },
          })
        return page([doc])
      }
      if (path !== '/notes' && path !== '/notes/' + noteId) return fail(404, 'NOT_FOUND')
      if (init.method && init.method !== 'GET') {
        state.writes.push(init)
        if (state.writeError)
          return fail(state.writeError, state.writeError === 401 ? 'UNAUTHENTICATED' : 'NOT_FOUND')
        if (init.method === 'DELETE') {
          state.notes = []
          return new Response(null, { status: 204 })
        }
        const next = { ...item, ...JSON.parse(String(init.body)) }
        if (!next.documentId) next.document = null
        state.notes = [next]
        return ok(next)
      }
      await state.pending
      if (state.readError) return fail(404, 'NOT_FOUND')
      if (path === '/notes/' + noteId) return ok(item)
      if (state.extra)
        return ok({
          items: second ? [{ ...item, title: 'Ghi chú khác' }] : state.notes,
          pagination: { page: second ? 2 : 1, total: 21, limit: 20 },
        })
      return page(state.notes)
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

it('restores only valid learner return paths for new and existing notes', () => {
  for (const target of [list, list + '/new', list + '/' + noteId]) {
    expect(getPostLoginPath('INSTRUCTOR', { returnTo: target })).toBe(target)
    expect(getPostLoginPath('ADMIN', { returnTo: target })).toBe('/admin')
  }
  expect(getPostLoginPath('STUDENT', { returnTo: list + '/invalid' })).toBe('/app')
})
it('shows loading, sanitized errors, retry and empty state', async () => {
  const { state } = open()
  let resolve!: () => void
  state.pending = new Promise<void>((done) => {
    resolve = done
  })
  state.readError = true
  await screen.findByText('Đang tải ghi chú…')
  resolve()
  expect((await screen.findByRole('alert')).textContent).toContain('Không tìm thấy')
  expect(screen.queryByText('private debug data')).toBeNull()
  state.readError = false
  state.notes = []
  fireEvent.click(button('Thử lại'))
  await screen.findByText('Bạn chưa có ghi chú nào')
  expect(screen.getByRole('link', { name: 'Tạo ghi chú' }).getAttribute('href')).toBe(list + '/new')
})
it('renders linked notes, date and paginated results with identity keys', async () => {
  const { state, client, router } = open()
  state.extra = true
  const link = await screen.findByRole('link', { name: item.title })
  expect(link.getAttribute('href')).toBe(list + '/' + noteId)
  expect(screen.getByText(doc.title)).toBeTruthy()
  expect(document.querySelector('time')?.dateTime).toBe(stamp)
  fireEvent.click(button('Sau'))
  await screen.findByText('Ghi chú khác')
  expect(router.state.location.search).toBe('?page=2')
  expect(client.getQueryCache().findAll({ queryKey: ['notes', id, 'STUDENT'] })).toHaveLength(2)
})
it('creates using just the trimmed title, untouched Markdown and selected document, loading more options', async () => {
  const { state } = open(list + '/new')
  state.extra = true
  const title = await screen.findByLabelText('Tiêu đề')
  fireEvent.change(title, { target: { value: '  Đề cương ' } })
  fireEvent.change(source(), { target: { value: '  # Bài 1  \n' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Tải thêm tài liệu' }))
  await screen.findByRole('option', { name: 'Trang sau' })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: other } })
  fireEvent.click(button('Lưu ghi chú'))
  await screen.findByRole('link', { name: 'Đề cương' })
  expect(state.writes).toHaveLength(1)
  expect(state.writes[0]?.method).toBe('POST')
  expect(JSON.parse(String(state.writes[0]?.body))).toEqual({
    title: 'Đề cương',
    markdown: '  # Bài 1  \n',
    documentId: other,
  })
})
it('edits only changed fields and explicitly unlinks, invalidating the detail cache', async () => {
  const { state, client } = open(list + '/' + noteId)
  await screen.findByDisplayValue(item.markdown)
  fireEvent.change(source(), { target: { value: 'Mới' } })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } })
  fireEvent.click(button('Lưu ghi chú'))
  await screen.findByText('Không liên kết tài liệu')
  expect(state.writes[0]?.method).toBe('PATCH')
  expect(JSON.parse(String(state.writes[0]?.body))).toEqual({ markdown: 'Mới', documentId: null })
  expect(client.getQueryState(['notes', id, 'STUDENT', '/notes/' + noteId])?.isInvalidated).toBe(
    true,
  )
})
it('renders safe Markdown as React nodes, never HTML, handlers or unsafe links', async () => {
  open(list + '/new')
  const input = await screen.findByLabelText('Nội dung Markdown')
  const raw =
    '# Ôn tập\n**Mảng**\n<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n[x](JaVaScRiPt:evil) [y](data:text/html,x) [z](https://example.test/)'
  fireEvent.change(input, { target: { value: raw } })
  const preview = screen.getByRole('region', { name: 'Xem trước' })
  expect(within(preview).getByRole('heading', { name: 'Ôn tập' })).toBeTruthy()
  expect(preview.querySelector('strong')?.textContent).toBe('Mảng')
  expect(preview.querySelector('script,img,[onerror]')).toBeNull()
  expect(preview.textContent).toContain('<script>alert(1)</script>')
  expect(Array.from(preview.querySelectorAll('a'), (el) => el.href)).toEqual([
    'https://example.test/',
  ])
  expect(source().value).toBe(raw)
})
it('blocks invalid title and UTF-8 overflow before submitting', async () => {
  const { state } = open(list + '/new')
  const title = await screen.findByLabelText('Tiêu đề')
  fireEvent.click(button('Lưu ghi chú'))
  expect(title.getAttribute('aria-invalid')).toBe('true')
  fireEvent.change(title, { target: { value: '😀'.repeat(151) } })
  fireEvent.click(button('Lưu ghi chú'))
  expect(title.getAttribute('aria-invalid')).toBe('true')
  fireEvent.change(title, { target: { value: 'Hợp lệ' } })
  fireEvent.change(source(), { target: { value: '😀'.repeat(8193) } })
  fireEvent.click(button('Lưu ghi chú'))
  expect(source().getAttribute('aria-invalid')).toBe('true')
  expect(state.writes).toHaveLength(0)
})
it.each([401, 404, 503])(
  'keeps a failed draft without replaying POST after HTTP %i',
  async (status) => {
    const { state } = open(list + '/new')
    state.writeError = status
    fireEvent.change(await screen.findByLabelText('Tiêu đề'), { target: { value: 'Bản nháp' } })
    fireEvent.change(source(), { target: { value: 'Nội dung chưa lưu' } })
    fireEvent.click(button('Lưu ghi chú'))
    await screen.findByRole('alert')
    expect(state.writes).toHaveLength(1)
    expect(source().value).toBe('Nội dung chưa lưu')
    if (status === 401) {
      expect(state.sessionChecks).toBe(0)
      state.writeError = 0
      fireEvent.click(button('Lưu ghi chú'))
      await screen.findByRole('link', { name: 'Bản nháp' })
      expect(state.sessionChecks).toBe(1)
      expect(state.writes).toHaveLength(2)
    }
  },
)
it('keeps the existing draft on a stale source error, then sends just the changed text', async () => {
  const { state } = open(list + '/' + noteId)
  state.extra = true
  state.writeError = 404
  await screen.findByDisplayValue(item.markdown)
  fireEvent.click(await screen.findByRole('button', { name: 'Tải thêm tài liệu' }))
  await screen.findByRole('option', { name: 'Trang sau' })
  fireEvent.change(screen.getByRole('combobox'), { target: { value: other } })
  fireEvent.change(source(), { target: { value: 'Bài mới' } })
  fireEvent.click(button('Lưu ghi chú'))
  expect((await screen.findByRole('alert')).textContent).toContain('bỏ liên kết')
  expect(source().value).toBe('Bài mới')
  state.writeError = 0
  fireEvent.change(screen.getByRole('combobox'), { target: { value: id } })
  fireEvent.click(button('Lưu ghi chú'))
  await screen.findByRole('link', { name: item.title })
  expect(state.writes.map((write) => JSON.parse(String(write.body)))).toEqual([
    { markdown: 'Bài mới', documentId: other },
    { markdown: 'Bài mới' },
  ])
})
it('allows an unlinked draft when document selection fails and retries the selector', async () => {
  const { state } = open(list + '/new')
  state.docError = true
  await screen.findByRole('alert')
  fireEvent.change(source(), { target: { value: 'Bản nháp' } })
  state.docError = false
  fireEvent.click(button('Thử lại'))
  await screen.findByRole('option', { name: doc.title })
  expect(source().value).toBe('Bản nháp')
})
it('blocks navigation, keeps the draft on cancel and permits explicit discard', async () => {
  const { router } = open(list + '/new')
  const input = await screen.findByLabelText('Nội dung Markdown')
  fireEvent.change(input, { target: { value: 'Giữ lại' } })
  const leave = screen.getByRole('link', { name: 'Hủy' })
  fireEvent.click(leave)
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }))
  expect(source().value).toBe('Giữ lại')
  fireEvent.click(leave)
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }))
  await waitFor(() => expect(router.state.location.pathname).toBe(list))
})
it('requires keyboard confirmation before deleting a note and refetches the list', async () => {
  const { state } = open()
  const keyboard = userEvent.setup()
  const remove = await screen.findByRole('button', { name: 'Xóa ' + item.title })
  remove.focus()
  await keyboard.keyboard('{Enter}')
  const dialog = await screen.findByRole('dialog')
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Hủy' }))
  await keyboard.keyboard('{Enter}')
  expect(state.writes).toHaveLength(0)
  expect(document.activeElement).toBe(remove)
  await keyboard.keyboard('{Enter}')
  await keyboard.tab()
  await keyboard.keyboard('{Enter}')
  await screen.findByText('Bạn chưa có ghi chú nào')
  expect(state.writes.map((w) => w.method)).toEqual(['DELETE'])
})
it.each(['identity', 'role'] as const)(
  'removes the old cache when refresh changes %s',
  async (field) => {
    const { state, router, client } = open()
    await screen.findByRole('link', { name: item.title })
    await act(() => router.navigate(list + '/new'))
    await screen.findByRole('option', { name: doc.title })
    if (field === 'identity') state.identity = other
    else state.role = 'INSTRUCTOR'
    state.notes = []
    await act(() => router.navigate(list))
    await screen.findByText('Bạn chưa có ghi chú nào')
    expect(client.getQueryCache().findAll({ queryKey: ['notes', id, 'STUDENT'] })).toHaveLength(0)
    expect(screen.queryByText(item.title)).toBeNull()
  },
)
