// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeAll, it, expect, vi } from 'vitest'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '../../app/providers/query-client'
import { createAppRoutes } from '../../app/router/app-routes'
import AuthProvider from '../auth/AuthProvider'
import { getPostLoginPath } from '../auth/auth-policy'
import { base, home, queue, predicted, initial, valid } from './data'

const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const stamp = '2026-12-15T00:00:00.000Z'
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
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
function open(
  initial: string,
  role = 'STUDENT',
  handler: (resource: string, init: RequestInit) => Promise<Response>,
) {
  vi.stubGlobal('crypto', webcrypto)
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
      return handler(resource, init)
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
}
const uri = home + '/' + id(4)
const draft = {
  ...initial('Ứng viên TEST'),
  education: 'Kỹ thuật',
  motivation: 'Dạy thử nghiệm',
  expertise: 'React',
  createdAt: stamp,
  updatedAt: stamp,
  version: 1,
  id: id(4),
  status: 'DRAFT',
  submittedAt: null,
  consentAt: null,
  reviewedAt: null,
  withdrawnAt: null,
  reviewReason: null,
  evidence: [],
  evidenceExpired: false,
}
const file = {
  id: id(5),
  state: 'READY',
  evidenceType: 'OTHER',
  mimeType: 'image/png',
  sizeBytes: 4,
  createdAt: stamp,
}
const pending = {
  ...draft,
  status: 'PENDING',
  version: 3,
  submittedAt: stamp,
  consentAt: stamp,
  evidence: [file],
  applicant: { role: 'STUDENT', status: 'ACTIVE' },
}
function gate() {
  let release!: (result: Response) => void
  const wait = new Promise<Response>((resolve) => {
    release = resolve
  })
  return { wait, release }
}
async function fill() {
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo bản nháp' }))
  change(/Tên ứng viên/, draft.applicantName)
  change(/Học vấn và chuyên ngành/, draft.education)
  change(/Lĩnh vực giảng dạy/, draft.expertise)
  expect(button('Lưu bản nháp').matches(':disabled')).toBe(true)
  change(/Định hướng giảng dạy/, draft.motivation)
  fireEvent.click(button('Lưu bản nháp'))
}
it('matches backend receipt vectors and filters post-login by role and shape', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const app = await predicted(id(1), id(2))
  expect(app).toBe('3ad1b94e-429e-86c5-804f-f6a09d531616')
  expect(await predicted(id(1), id(2), app)).toBe('952681e4-6a3b-856d-9fbf-69e0af421040')
  expect(valid(draft)).toBe(true)
  for (const expertise of ['  ', 'test\u202ereal', 'a'.repeat(301)])
    expect(valid({ ...draft, expertise })).toBe(false)
  expect(getPostLoginPath('STUDENT', { returnTo: uri })).toBe(uri)
  for (const returnTo of [uri + '?workspace=learning', uri + '#tab', home + '/not-a-uuid', queue])
    expect(getPostLoginPath('STUDENT', { returnTo })).toBe('/app')
  expect(getPostLoginPath('INSTRUCTOR', { returnTo: uri })).toBe('/instructor/courses')
})
it.each([400, 409, 429])(
  'keeps only the create key after lost response, 404, delayed %i and remount',
  async (status) => {
    const keys: string[] = []
    const next = gate()
    const handle = async (resource: string, init: RequestInit) => {
      if (resource === base && init.method !== 'POST') return page([])
      if (init.method !== 'POST') return fail(404)
      keys.push(JSON.parse(String(init.body)).requestKey)
      if (keys.length === 1) throw Error('lost')
      return next.wait
    }
    open(home, 'STUDENT', handle)
    await fill()
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra kết quả' }))
    await screen.findByText(/Yêu cầu trước có thể/)
    fireEvent.click(button('Gửi lại yêu cầu tạo'))
    await waitFor(() => expect(keys).toHaveLength(2))
    expect(keys[0]).toBe(keys[1])
    expect(button('Gửi lại yêu cầu tạo').matches(':disabled')).toBe(true)
    await act(async () => next.release(fail(status)))
    await screen.findByText(
      status === 400
        ? /Dữ liệu chưa hợp lệ/
        : status === 409
          ? /Hồ sơ đã thay đổi/
          : /Quá nhiều yêu cầu/,
    )
    await waitFor(() => expect(button('Kiểm tra kết quả').matches(':disabled')).toBe(false))
    expect(Object.values(sessionStorage)).toEqual([keys[0]])
    expect(document.body.textContent).not.toContain('private debug details')
    cleanup()
    const app = await predicted(id(1), keys[0]!)
    open(home, 'STUDENT', async (url) => (url === base ? page([]) : ok({ ...draft, id: app })))
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra kết quả' }))
    await screen.findByText('Hoàn thiện hồ sơ')
    expect(sessionStorage.length).toBe(0)
    expect(keys).toHaveLength(2)
  },
)
it('rejects empty and unsupported files, reconciles an interrupted upload and reads the updated version before submit', async () => {
  let token = '',
    reads = 0
  const posted = gate()
  const handle = async (url: string, init: RequestInit) => {
    if (init.method === 'POST') {
      token = String((init.body as FormData).get('requestKey'))
      return posted.wait
    }
    const ready = { ...file, id: token ? await predicted(id(1), token, draft.id) : file.id }
    if (url.includes('/evidence/')) return ok(ready)
    return ok(++reads === 3 ? { ...draft, version: 2, evidence: [ready] } : draft)
  }
  open(uri, 'STUDENT', handle)
  const input = await screen.findByLabelText('Chọn tệp')
  for (const fixture of [
    new File([], 'TEST.png', { type: 'image/png' }),
    new File(['test'], 'TEST.html', { type: 'text/html' }),
  ]) {
    fireEvent.change(input, { target: { files: [fixture] } })
    expect(button('Tải minh chứng lên').matches(':disabled')).toBe(true)
  }
  fireEvent.change(input, {
    target: { files: [new File(['TEST'], 'private.png', { type: 'image/png' })] },
  })
  fireEvent.click(button('Tải minh chứng lên'))
  await waitFor(() => expect(token).toBeTruthy())
  fireEvent.click(button('Dừng tải'))
  expect(Object.values(sessionStorage)).toEqual([token])
  cleanup()
  await act(async () => posted.release(fail(429)))
  open(uri, 'STUDENT', handle)
  fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra kết quả' }))
  await screen.findByRole('button', { name: 'Tải xuống' })
  expect(sessionStorage.length).toBe(0)
  expect(button('Gửi hồ sơ').matches(':disabled')).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  expect(button('Gửi hồ sơ').matches(':disabled')).toBe(false)
})
it.each([409, 503])(
  'reads the winner after decision error %i without resubmitting',
  async (status) => {
    let calls = 0
    const post = gate()
    open(queue + '/' + draft.id, 'ADMIN', async (url, init) => {
      if (url.endsWith('/decision')) {
        calls++
        expect(JSON.parse(String(init.body))).toEqual({
          decision: 'APPROVE',
          expectedVersion: 3,
          reason: 'TEST',
        })
        return post.wait
      }
      return ok(
        calls
          ? {
              ...pending,
              version: 4,
              status: 'REJECTED',
              reviewedAt: stamp,
              reviewReason: 'Bổ sung tài liệu',
            }
          : pending,
      )
    })
    const reason = await screen.findByLabelText(/Nhận xét bắt buộc/)
    expect(button('Từ chối').matches(':disabled')).toBe(true)
    fireEvent.change(reason, { target: { value: 'TEST' } })
    fireEvent.click(button('Phê duyệt'))
    fireEvent.click(button('Xác nhận phê duyệt'))
    await waitFor(() => expect(calls).toBe(1))
    expect(button('Phê duyệt').matches(':disabled')).toBe(true)
    await act(async () => post.release(fail(status)))
    await screen.findByText(/Bổ sung tài liệu/)
    expect(screen.queryByRole('button', { name: 'Phê duyệt' })).toBeNull()
    expect(calls).toBe(1)
  },
)
it('keeps an instructor history read-only and ignores another identity receipt', async () => {
  sessionStorage.setItem(
    JSON.stringify(['instructor-application', id(2), 'STUDENT', 'create']),
    id(4),
  )
  open(home, 'INSTRUCTOR', async () => page([{ ...pending, status: 'APPROVED' }]))
  await screen.findByText('Đã được phê duyệt')
  expect(screen.queryByText('Kiểm tra kết quả')).toBeNull()
  expect(screen.queryByText('Tạo bản nháp')).toBeNull()
})

it('clears the authenticated workspace on 401 without retrying a dirty decision', async () => {
  let calls = 0
  open(queue + '/' + draft.id, 'ADMIN', async (url) => {
    if (url.endsWith('/decision')) {
      calls++
      return fail(401)
    }
    return ok(pending)
  })
  fireEvent.change(await screen.findByLabelText(/Nhận xét bắt buộc/), { target: { value: 'TEST' } })
  fireEvent.click(button('Từ chối'))
  fireEvent.click(button('Xác nhận từ chối'))
  await screen.findByRole('heading', { name: 'Đăng nhập' })
  expect(calls).toBe(1)
  expect(screen.queryByText(draft.education)).toBeNull()
})
