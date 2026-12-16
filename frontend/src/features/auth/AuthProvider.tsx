import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { z } from 'zod'
import { AuthContext } from './auth.context'
import type { AuthState } from './auth.types'
import { AccountContext } from './account.context'
import { apiRequest } from '../../lib/api/api-client'
import { ApiError } from '../../lib/api/api-error'
import { clearOwnerTurns } from '../tutor/pending-turn'
import {
  loginAccount,
  logoutAccount,
  refreshAccount,
  registerAccount,
  loginSchema,
  registerSchema,
  type AccountSession,
  type AccountRequestOptions,
} from './account.api'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<AuthState>({ status: 'checking', user: null })
  const session = useRef<AccountSession | null>(null)
  const pendingRefresh = useRef<Promise<AccountSession> | null>(null)
  const busy = useRef(false)
  const generation = useRef(0)

  const apply = useCallback(
    (next: AccountSession) => {
      const previous = session.current
      if (
        previous &&
        (previous.user.id !== next.user.id || previous.user.role !== next.user.role)
      ) {
        clearOwnerTurns(previous.user.id)
        queryClient.clear()
      }
      session.current = next
      setState({ status: 'authenticated', user: { id: next.user.id, role: next.user.role } })
    },
    [queryClient],
  )

  const clearLocalSession = useCallback(() => {
    generation.current++
    if (session.current) clearOwnerTurns(session.current.user.id)
    session.current = null
    queryClient.clear()
    setState({ status: 'unauthenticated', user: null })
  }, [queryClient])

  const restore = useCallback((): Promise<AccountSession> => {
    if (pendingRefresh.current) return pendingRefresh.current
    if (busy.current)
      return Promise.reject(
        new ApiError('Account operation in progress.', { code: 'UNAUTHENTICATED', status: 401 }),
      )
    const startedGeneration = generation.current
    const work = refreshAccount()
      .then((next) => {
        if (generation.current !== startedGeneration)
          throw new ApiError('Session changed.', { code: 'UNAUTHENTICATED', status: 401 })
        apply(next)
        return next
      })
      .catch((error: unknown) => {
        if (generation.current === startedGeneration) clearLocalSession()
        throw error
      })
      .finally(() => {
        pendingRefresh.current = null
      })
    pendingRefresh.current = work
    return work
  }, [apply, clearLocalSession])

  useEffect(() => {
    void restore().catch(() => undefined)
  }, [restore])

  const exclusive = useCallback(async (action: () => Promise<void>) => {
    if (busy.current) throw new Error('Another account operation is in progress.')
    busy.current = true
    try {
      await pendingRefresh.current?.catch(() => undefined)
      await action()
    } finally {
      busy.current = false
    }
  }, [])

  const login = useCallback(
    async (email: string, password: string) => {
      const input = loginSchema.parse({ email, password })
      await exclusive(async () => {
        const next = await loginAccount(input)
        generation.current++
        queryClient.clear()
        apply(next)
      })
    },
    [apply, exclusive, queryClient],
  )

  const register = useCallback(
    async (email: string) => {
      const input = registerSchema.parse({ email })
      await exclusive(async () => {
        await registerAccount(input)
      })
    },
    [exclusive],
  )

  const logout = useCallback(async () => {
    await exclusive(async () => {
      await logoutAccount(session.current?.accessToken)
      clearLocalSession()
    })
  }, [clearLocalSession, exclusive])

  const request = useCallback(
    async <T,>(
      path: string,
      schema: z.ZodType<T>,
      { retryUnauthorized = true, ...options }: AccountRequestOptions = {},
    ): Promise<T> => {
      const first = session.current
      const startedGeneration = generation.current
      if (!first || busy.current)
        throw new ApiError('Authentication required.', { code: 'UNAUTHENTICATED', status: 401 })
      function send(token: string) {
        const headers = new Headers(options.headers)
        headers.set('Authorization', `Bearer ${token}`)
        return apiRequest(path, schema, {
          ...options,
          headers,
          credentials: options.credentials ?? 'omit',
        })
      }
      try {
        return await send(first.accessToken)
      } catch (error) {
        if (
          !retryUnauthorized ||
          !(error instanceof ApiError) ||
          error.status !== 401 ||
          error.code !== 'UNAUTHENTICATED' ||
          options.signal?.aborted ||
          generation.current !== startedGeneration ||
          busy.current
        )
          throw error
        // Only retry a request rejected at the authentication guard, never a network failure.
        const current = session.current
        const next =
          current && current.accessToken !== first.accessToken ? current : await restore()
        if (
          generation.current !== startedGeneration ||
          next.user.id !== first.user.id ||
          next.user.role !== first.user.role ||
          options.signal?.aborted
        )
          throw error
        return send(next.accessToken)
      }
    },
    [restore],
  )

  const actions = useMemo(
    () => ({ login, register, logout, clearLocalSession, request }),
    [login, register, logout, clearLocalSession, request],
  )
  return (
    <AuthContext.Provider value={state}>
      <AccountContext.Provider value={actions}>{children}</AccountContext.Provider>
    </AuthContext.Provider>
  )
}
