// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'
import { getPostLoginPath } from '../auth/auth-policy'
import { pathFields, itemFields, listParams, type PathWithItems } from './path-data'

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const stamp = '2026-12-15T00:00:00.000Z'
const fields = {
  title: 'React căn bản',
  goal: 'Viết ứng dụng',
  level: 'BEGINNER' as const,
  targetDays: 30,
  minutesPerDay: 30,
}
const topic = { id: id(3), label: 'React JS' }
const path: PathWithItems = {
  ...fields,
  id: id(2),
  createdAt: stamp,
  updatedAt: stamp,
  total: 2,
  completed: 0,
  progress: 0,
  status: 'NOT_STARTED',
  items: ['JSX', 'Hook'].map((title, index) => ({
    title,
    id: id(4 + index),
    pathId: id(2),
    topic,
    topicId: topic.id,
    description: '',
    sortOrder: index,
    status: 'NOT_STARTED',
    estimatedMinutes: 30,
  })),
}
const url = '/app/paths/' + path.id
const api = '/learning-paths/' + path.id
const ok = (data: unknown) => Response.json({ success: true, data })
const fail = (status: number) =>
  Response.json(
    {
      success: false,
      error: { code: status === 409 ? 'CONFLICT' : 'NOT_FOUND', message: 'private debug details' },
    },
    { status },
  )
const page = (items: unknown[]) =>
  ok({ items, pagination: { page: 1, limit: 20, total: items.length } })
const change = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const button = (name: string) => screen.getByRole('button', { name })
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
function open(initial: string, role = 'STUDENT') {
  const state = {
    data: structuredClone(path),
    reads: 0,
    lists: 0,
    error: 0,
    writeError: 0,
    empty: false,
    delay: Promise.resolve(),
    writes: [] as { method: string; path: string; json: unknown }[],
  }
  const account = {
    id: id(1),
    role,
    email: 'learner@example.test',
    status: 'ACTIVE',
    displayName: 'An',
    avatarUrl: null,
    bio: null,
    preferences: {},
    createdAt: stamp,
    updatedAt: stamp,
    emailVerifiedAt: stamp,
  }
  vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000/api/v1')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      const { pathname } = new URL(input)
      const resource = pathname.slice('/api/v1'.length)
      if (resource === '/auth/refresh') return ok({ user: account, accessToken: 'test' })
      if (resource === '/users/me') return ok(account)
      if (new Headers(init.headers).get('authorization') !== 'Bearer test') return fail(401)
      const method = init.method ?? 'GET'
      if (method !== 'GET') {
        const json = init.body ? JSON.parse(String(init.body)) : undefined
        state.writes.push({ method, path: resource, json })
        if (state.writeError) return fail(state.writeError)
        if (resource === '/learning-paths') return ok(state.data)
        if (resource === api + '/items') return ok(state.data.items[0])
        if (resource === '/learning-path-items/' + id(4)) {
          state.data.items[0].status = 'COMPLETED'
          Object.assign(state.data, { status: 'IN_PROGRESS', progress: 50, completed: 1 })
          return ok(state.data.items[0])
        }
        return new Response(null, { status: 204 })
      }
      if (resource === '/topics') return page([topic])
      if (resource === '/learning-paths') {
        state.lists++
        await state.delay
        return state.error ? fail(state.error) : page(state.empty ? [] : [state.data])
      }
      if (resource === api) {
        state.reads++
        return state.error ? fail(state.error) : ok(state.data)
      }
      return fail(404)
    }),
  )
  const router = createMemoryRouter(createAppRoutes(), { initialEntries: [initial] })
  const client = createQueryClient()
  render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { state, client, router, user: userEvent.setup() }
}

it('matches validation boundaries and only forwards known list filters', () => {
  expect(
    pathFields.safeParse({ ...fields, title: 'a', targetDays: 1, minutesPerDay: 15 }).success,
  ).toBe(true)
  expect(
    pathFields.safeParse({ ...fields, title: 'a'.repeat(150), targetDays: 365, minutesPerDay: 480 })
      .success,
  ).toBe(true)
  for (const bad of [
    { title: 'a'.repeat(151) },
    { title: ' ' },
    { goal: ' ' },
    { level: 'BAD' },
    { targetDays: 0 },
    { targetDays: 366 },
    { targetDays: 1.2 },
    { minutesPerDay: 14 },
    { minutesPerDay: 481 },
  ])
    expect(pathFields.safeParse({ ...fields, ...bad }).success).toBe(false)
  const task = {
    title: 'A',
    status: 'COMPLETED',
    estimatedMinutes: 0,
    description: '',
    topicLabel: ' Ｒeact   JS ',
  }
  expect(itemFields.parse(task).topicLabel).toBe('React JS')
  for (const bad of [
    { title: ' ' },
    { topicLabel: ' ' },
    { estimatedMinutes: -1 },
    { status: 'BAD' },
  ])
    expect(itemFields.safeParse({ ...task, ...bad }).success).toBe(false)
  expect(
    listParams(
      new URLSearchParams('ownerId=x&search=React&page=0&status=BAD&level=ADVANCED'),
    ).toString(),
  ).toBe('search=React&level=ADVANCED')
})
it('permits verified return paths for learners, and rejects admin and malformed UUIDs', async () => {
  for (const target of [url + '?page=2', url + '/edit', '/app/paths/new']) {
    expect(getPostLoginPath('INSTRUCTOR', { returnTo: target })).toBe(target)
    expect(getPostLoginPath('ADMIN', { returnTo: target })).toBe('/admin')
  }
  expect(getPostLoginPath('STUDENT', { returnTo: '/app/paths/x/edit' })).toBe('/app')
  const { state } = open(url, 'ADMIN')
  await screen.findByRole('heading', { name: 'Không có quyền truy cập' })
  expect(state.reads).toBe(0)
})
it('shows loading, a safe retry and the empty result after a failed read', async () => {
  const { state, user } = open('/app/paths?search=React')
  let release!: () => void
  state.delay = new Promise<void>((resolve) => {
    release = resolve
  })
  state.error = 403
  await screen.findByText('Đang tải danh sách lộ trình…')
  release()
  await screen.findByRole('alert')
  expect(screen.queryByText(/private debug/)).toBeNull()
  state.error = 0
  state.empty = true
  await user.click(button('Thử lại'))
  await screen.findByText('Không tìm thấy lộ trình')
  expect(state.lists).toBe(2)
  expect(state.writes).toEqual([])
})
it('validates create, protects unsaved changes, and navigates after one successful POST', async () => {
  const { router, state, user } = open('/app/paths/new?search=React')
  await screen.findByLabelText('Tiêu đề')
  change('Tiêu đề', ' React căn bản ')
  change('Mục tiêu học tập', fields.goal)
  change(/Số ngày/, '366')
  await user.click(button('Tạo lộ trình'))
  await screen.findByRole('alert')
  expect(state.writes).toHaveLength(0)
  await user.click(screen.getByRole('link', { name: 'Hủy' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Hủy' }))
  expect((screen.getByLabelText('Tiêu đề') as HTMLInputElement).value).toBe(' React căn bản ')
  change(/Số ngày/, '30')
  await user.click(button('Tạo lộ trình'))
  await screen.findByRole('heading', { name: fields.title })
  expect(router.state.location.pathname + router.state.location.search).toBe(url + '?search=React')
  expect(state.writes).toEqual([{ method: 'POST', path: '/learning-paths', json: fields }])
})
it('invalidates the current identity only and preserves search and level on return', async () => {
  const search = '?search=React&level=BEGINNER'
  const { state, user, client, router } = open('/app/paths' + search)
  const key = ['learning-path', id(1), 'STUDENT', '/learning-paths' + search]
  const other = ['learning-path', id(9), 'STUDENT', '/learning-paths' + search]
  client.setQueryData(other, {})
  await user.click(await screen.findByRole('link', { name: fields.title }))
  await screen.findByText('JSX')
  change('Trạng thái JSX', 'COMPLETED')
  await screen.findByText('50%')
  expect(state.writes).toEqual([
    { method: 'PATCH', path: '/learning-path-items/' + id(4), json: { status: 'COMPLETED' } },
  ])
  expect(client.getQueryState(key)?.isInvalidated).toBe(true)
  expect(client.getQueryState(other)?.isInvalidated).toBe(false)
  await user.click(screen.getByRole('link', { name: 'Danh sách lộ trình' }))
  await screen.findByText('1/2 nhiệm vụ đã hoàn thành')
  expect(router.state.location.search).toBe(search)
  expect(state.lists).toBe(2)
  expect(state.reads).toBe(2)
})
it('uses a selected canonical ID and keeps the draft when saving fails', async () => {
  const { state, user } = open(url)
  state.writeError = 409
  await user.click(await screen.findByRole('button', { name: 'Thêm nhiệm vụ' }))
  change('Tên nhiệm vụ', 'Ví dụ')
  await user.click(await screen.findByRole('button', { name: 'React JS' }))
  await user.click(button('Lưu nhiệm vụ'))
  await screen.findByRole('alert')
  expect(screen.getByDisplayValue('Ví dụ')).toBeTruthy()
  expect(state.writes).toEqual([
    {
      method: 'POST',
      path: api + '/items',
      json: {
        title: 'Ví dụ',
        description: '',
        topicId: topic.id,
        estimatedMinutes: 30,
        status: 'NOT_STARTED',
      },
    },
  ])
  await user.click(button('Hủy'))
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Bỏ thay đổi' }),
  )
  expect(screen.queryByLabelText('Tên nhiệm vụ')).toBeNull()
})
it('only patches changed fields when editing a task from an old snapshot', async () => {
  const { state, user } = open(url)
  await user.click(await screen.findByRole('button', { name: 'Sửa nhiệm vụ JSX' }))
  change(/Mô tả/, 'Bài thực hành')
  await user.click(button('Lưu nhiệm vụ'))
  await screen.findByText('50%')
  expect(state.writes).toEqual([
    {
      method: 'PATCH',
      path: '/learning-path-items/' + id(4),
      json: { description: 'Bài thực hành' },
    },
  ])
  expect(screen.queryByLabelText('Tên nhiệm vụ')).toBeNull()
})
it('sends all siblings once from the keyboard and refreshes after a conflict', async () => {
  const { state, user } = open(url)
  state.writeError = 409
  const up = await screen.findByRole('button', { name: 'Chuyển lên: Hook' })
  up.focus()
  await user.keyboard('{Enter}')
  await screen.findByText(/Lộ trình đã thay đổi/)
  expect(state.reads).toBe(2)
  expect(state.writes).toEqual([
    { method: 'PATCH', path: api + '/items/reorder', json: { orderedIds: [id(5), id(4)] } },
  ])
})
it('never deletes on cancel and navigates to the filtered list on confirmed 204', async () => {
  const { user, state, router } = open(url + '?search=React')
  const remove = await screen.findByRole('button', { name: 'Xóa lộ trình ' + fields.title })
  await user.click(remove)
  await user.click(button('Hủy'))
  expect(state.writes).toHaveLength(0)
  state.empty = true
  await user.click(remove)
  await user.click(button('Xóa lộ trình'))
  await screen.findByText('Không tìm thấy lộ trình')
  await waitFor(() => expect(router.state.location.search).toBe('?search=React'))
  expect(state.writes).toEqual([{ method: 'DELETE', path: api }])
  expect(state.reads).toBe(1)
})
