import { QueryClient } from '@tanstack/react-query'

import { ApiError } from '../../lib/api/api-error'

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,

        refetchOnWindowFocus: false,

        retry: (failureCount, error) => {
          if (failureCount >= 1) {
            return false
          }

          if (!(error instanceof ApiError)) {
            return false
          }

          return (
            error.code === 'NETWORK_ERROR' ||
            (error.status !== null && error.status >= 500 && error.status <= 599)
          )
        },
      },

      mutations: {
        retry: false,
      },
    },
  })
}
