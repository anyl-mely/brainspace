import type { ReactNode } from 'react'

import { AuthContext } from './auth.context'
import type { AuthState } from './auth.types'

type AuthProviderProps = {
  children: ReactNode
}

// Foundation only: session verification is not implemented.
// No mock user or simulated login in the application.
const initialAuthState: AuthState = {
  status: 'unauthenticated',
  user: null,
}

export default function AuthProvider({ children }: AuthProviderProps) {
  return <AuthContext.Provider value={initialAuthState}>{children}</AuthContext.Provider>
}
