import { useState, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'

import AuthProvider from '../../features/auth/AuthProvider'
import { createQueryClient } from './query-client'

type AppProvidersProps = {
  children: ReactNode
}

export default function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(createQueryClient)

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  )
}
