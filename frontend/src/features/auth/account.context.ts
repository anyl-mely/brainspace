import { createContext, useContext } from 'react'
import type { z } from 'zod'
import type { AccountRequestOptions } from './account.api'

export interface AccountActions {
  login: (email: string, password: string) => Promise<void>
  register: (email: string) => Promise<void>
  logout: () => Promise<void>
  clearLocalSession: () => void
  request: <T>(path: string, schema: z.ZodType<T>, options?: AccountRequestOptions) => Promise<T>
}
export const AccountContext = createContext<AccountActions | null>(null)
export function useAccount() {
  const value = useContext(AccountContext)
  if (!value) throw new Error('useAccount must be used within AuthProvider')
  return value
}
