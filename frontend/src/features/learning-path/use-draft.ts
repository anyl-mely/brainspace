import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { detailSchema, pathSchema } from './path-data'
import { pathReceipt, previewFor, type Goals, type Preview } from './draft-data'

const endpoint = '/learning-paths'
const availability = z.object({ generationEnabled: z.boolean() })
type Action = 'generate' | 'save' | 'lookup'
function message(error: unknown, action: Action) {
  const status = error instanceof ApiError ? error.status : null
  if (status === 401) return 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'
  if (status === 403) return 'Bạn không còn quyền thực hiện thao tác này.'
  if (status === 400) return 'Dữ liệu chưa hợp lệ. Hãy kiểm tra lại thông tin.'
  if (status === 413) return 'Nội dung quá lớn. Hãy rút gọn bản nháp.'
  if (status === 429)
    return error instanceof ApiError && error.code === 'AI_QUOTA_EXCEEDED'
      ? 'Đã hết hạn mức AI hôm nay. Bạn vẫn có thể tạo thủ công.'
      : 'Quá nhiều yêu cầu. Vui lòng thử lại sau.'
  if (status === 409) return 'Yêu cầu bị xung đột. Hãy kiểm tra lại trước khi tiếp tục.'
  if (action === 'lookup')
    return status === 404
      ? 'Chưa tìm thấy lộ trình. Yêu cầu trước vẫn có thể đang được xử lý.'
      : 'Chưa thể kiểm tra kết quả. Vui lòng kiểm tra lại sau.'
  if (action === 'save')
    return status === 404
      ? 'Chủ đề không còn khả dụng. Hãy chọn lại.'
      : 'Chưa nhận được xác nhận lưu. Hãy kiểm tra kết quả.'
  if (status === 502 || (error instanceof ApiError && error.code === 'INVALID_RESPONSE'))
    return 'Bản nháp trả về không hợp lệ. Hãy thử lại hoặc tạo thủ công.'
  if (status === 503) return 'AI hiện không khả dụng. Bạn có thể tạo lộ trình thủ công.'
  if (status === 504 || (error instanceof DOMException && error.name === 'TimeoutError'))
    return 'AI phản hồi quá lâu. Hãy thử lại hoặc tạo thủ công.'
  return 'Mất kết nối khi tạo bản nháp. Bạn có thể thử lại hoặc tạo thủ công.'
}
export function storedReceipt(name: string) {
  try {
    return z.uuidv4().safeParse(sessionStorage.getItem(name)).data
  } catch {
    return undefined
  }
}
export function useDraft(name: string) {
  const { user } = useAuth()
  const account = useAccount()
  const client = useQueryClient()
  const owner = user!.id
  const role = user!.role
  const capability = useQuery({
    queryKey: ['learning-path', owner, role, 'generationEnabled'],
    queryFn: ({ signal }) =>
      account.request(endpoint + '?limit=1', availability, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
        retryUnauthorized: false,
      }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    networkMode: 'always',
  })
  const [key] = useState(() => storedReceipt(name) ?? crypto.randomUUID())
  const [pending, setPending] = useState(() => !!storedReceipt(name))
  const [absent, setAbsent] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState<Action>()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function remember(save: boolean) {
    try {
      if (save) sessionStorage.setItem(name, key)
      else if (sessionStorage.getItem(name) === key) sessionStorage.removeItem(name)
    } catch {
      setBlocked(true)
    }
  }
  // A synchronous lock covers the digest and dispatch as well as the response.
  async function run(
    action: Action,
    operation: (signal: AbortSignal) => Promise<void>,
    expired: () => void,
  ) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setBusy(action)
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(action === 'generate' ? 45000 : 30000),
    ])
    try {
      await operation(signal)
    } catch (e) {
      if (controller.signal.aborted) return
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setDenied(true)
        expired()
      }
      setError(message(e, action))
    } finally {
      if (!controller.signal.aborted) {
        active.current = null
        setBusy(undefined)
      }
    }
  }
  const generate = (input: Goals, show: (p: Preview) => void, expired: () => void) =>
    run(
      'generate',
      async (signal) => {
        const data = await account.request(endpoint + '/generate', previewFor(input), {
          method: 'POST',
          retryUnauthorized: false,
          signal,
          json: { ...input, requestKey: crypto.randomUUID(), confirmProviderTransfer: true },
        })
        signal.throwIfAborted()
        show(data)
      },
      expired,
    )
  function settle(data: object | null, done: (id: string) => void, expired: () => void) {
    if (data && pending && !absent) return
    return run(
      data ? 'save' : 'lookup',
      async (signal) => {
        const expected = await pathReceipt(owner, key)
        signal.throwIfAborted()
        if (data) remember(true)
        try {
          const opts = { signal, retryUnauthorized: false }
          const result = data
            ? await account.request(endpoint, pathSchema, {
                ...opts,
                method: 'POST',
                json: { ...data, requestKey: key },
              })
            : await account.request(endpoint + '/' + expected, detailSchema, opts)
          signal.throwIfAborted()
          if (result.id !== expected) throw Error('Receipt mismatch')
        } catch (e) {
          if (active.current?.signal.aborted) throw e
          const status = e instanceof ApiError ? e.status : null
          // A later rejection or early 404 cannot settle an earlier ambiguous POST.
          if (data) {
            const rejected =
              status !== null && status >= 400 && status < 500 && status !== 408 && status !== 409
            if (!pending && rejected) remember(false)
            else setPending(true)
          }
          setAbsent(!data && status === 404)
          throw e
        }
        remember(false)
        for (const family of [
          'learning-path',
          'learning-analytics',
          'topic-analytics',
          'review-recommendations',
        ]) {
          void client.invalidateQueries({ queryKey: [family, owner, role], refetchType: 'none' })
        }
        done(expected)
      },
      expired,
    )
  }
  const deniedCapability =
    capability.error instanceof ApiError && [401, 403].includes(capability.error.status ?? 0)
  return {
    capability,
    generate,
    settle,
    busy,
    error: deniedCapability ? message(capability.error, 'generate') : error,
    denied: denied || deniedCapability,
    pending,
    absent,
    blocked,
    clear: () => setError(''),
  }
}
