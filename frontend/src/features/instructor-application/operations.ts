import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { base, detail, errorText, foundFile, predicted, type Person } from './data'

export function usePrivate<T>(user: Person, url: string, schema: z.ZodType<T>) {
  const account = useAccount()
  return useQuery({
    queryKey: ['applications', user.id, user.role, url],
    queryFn: ({ signal }) =>
      account.request(url, schema, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
  })
}

export function useOperation(user: Person) {
  const account = useAccount()
  const client = useQueryClient()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const lock = useRef<AbortController | null>(null)
  useEffect(() => () => lock.current?.abort(), [])
  function invalidate() {
    for (const queryKey of [
      ['applications', user.id, user.role],
      ['account', user.id],
    ]) {
      void client.invalidateQueries({ queryKey, refetchType: 'none' })
    }
  }
  async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (lock.current) return
    const controller = new AbortController()
    lock.current = controller
    setBusy(label)
    setMessage('')
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60000)])
    try {
      await work(signal)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        account.clearLocalSession()
        return
      }
      setMessage(errorText(error))
    } finally {
      if (!controller.signal.aborted) {
        lock.current = null
        setBusy('')
      }
    }
  }
  return {
    account,
    run,
    message,
    busy,
    invalidate,
    clear: () => setMessage(''),
    cancel: () => {
      lock.current?.abort()
      lock.current = null
      setBusy('')
      setMessage('Đã dừng yêu cầu. Kiểm tra kết quả trước khi gửi lại.')
    },
  }
}
type Operation = ReturnType<typeof useOperation>
function saved(name: string) {
  try {
    return z.uuidv4().safeParse(sessionStorage.getItem(name)).data
  } catch {
    return undefined
  }
}
// Only UUIDs cross a reload. Losing a later response cannot settle a previous write.
export function useReceipt(user: Person, action: Operation, application?: string) {
  const name = JSON.stringify([
    'instructor-application',
    user.id,
    user.role,
    application ?? 'create',
  ])
  const [pending, track] = useState(() => saved(name))
  const [absent, setAbsent] = useState(false)
  const [blocked, setBlocked] = useState(false)
  function remember(value?: string) {
    track(value)
    setAbsent(false)
    try {
      if (value) sessionStorage.setItem(name, value)
      else sessionStorage.removeItem(name)
    } catch {
      setBlocked(true)
    }
  }
  function send(
    work: (key: string, signal: AbortSignal) => Promise<{ id: string }>,
    done: (id: string, signal: AbortSignal) => void | Promise<void>,
  ) {
    if (pending && !absent) return
    void action.run(application ? 'upload' : 'create', async (signal) => {
      const key = pending ?? crypto.randomUUID()
      const expected = await predicted(user.id, key, application)
      signal.throwIfAborted()
      remember(key)
      try {
        const result = await work(key, signal)
        signal.throwIfAborted()
        if (result.id !== expected) throw Error('Mismatched receipt')
      } catch (e) {
        if (signal.aborted) throw e
        if (
          !pending &&
          e instanceof ApiError &&
          e.status &&
          [400, 403, 404, 409, 413, 415, 429].includes(e.status)
        )
          remember()
        throw e
      }
      remember()
      action.invalidate()
      await done(expected, signal)
    })
  }
  function lookup(done: (id: string, signal: AbortSignal) => void | Promise<void>) {
    if (!pending) return
    void action.run('lookup', async (signal) => {
      setAbsent(false)
      const id = await predicted(user.id, pending, application)
      signal.throwIfAborted()
      const opts = { signal, retryUnauthorized: false }
      try {
        const result = application
          ? await action.account.request(
              base + '/' + application + '/evidence/' + id,
              foundFile,
              opts,
            )
          : await action.account.request(base + '/' + id, detail, opts)
        signal.throwIfAborted()
        if (result.id !== id) throw Error('Mismatched receipt')
        if ('state' in result && result.state === 'PROCESSING')
          throw new ApiError('Pending', { code: 'CONFLICT', status: 409 })
      } catch (e) {
        if (!signal.aborted && e instanceof ApiError && e.status === 404) setAbsent(true)
        throw e
      }
      remember()
      action.invalidate()
      await done(id, signal)
    })
  }
  return { pending, blocked, absent, send, lookup }
}
