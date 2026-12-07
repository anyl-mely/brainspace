import { useQuery } from '@tanstack/react-query'

import { getHealth } from '../../lib/api/health.api'
import { ApiError } from '../../lib/api/api-error'

export default function ApiHealthStatus() {
  const query = useQuery({
    queryKey: ['system', 'health'],
    queryFn: ({ signal }) => getHealth(signal),
    enabled: false,
    retry: false,
  })

  let status = 'Not checked'

  if (query.isFetching) {
    status = 'Checking API connection...'
  } else if (query.isPaused) {
    status = 'Waiting for network connection'
  } else if (query.isError) {
    const error = query.error

    status =
      error instanceof ApiError
        ? `Connection check failed — ${error.code}`
        : 'Connection check failed'
  } else if (query.isSuccess) {
    status = 'API responded successfully'
  }

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
      <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
        Development diagnostic
      </p>

      <h2 className="mt-2 text-xl font-bold">Backend connection</h2>

      <p aria-live="polite" className="mt-3 break-words text-sm text-slate-600">
        {status}
      </p>

      <button
        type="button"
        disabled={query.isFetching}
        onClick={() => {
          void query.refetch()
        }}
        className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {query.isFetching ? 'Checking...' : 'Check connection'}
      </button>
    </section>
  )
}
