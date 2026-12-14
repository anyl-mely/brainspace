import { useEffect } from 'react'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../../lib/api/api-error'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { progressSchema } from './course-data'
import { overviewPath } from './learning-overview'

export function accessFailure(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403 || error.status === 404)
  )
}

export function useLearningProgress(courseId: string, lessonId: string, lessonError: unknown) {
  const client = useQueryClient()
  const account = useAccount()
  const { user } = useAuth()
  const scope = ['course', user?.id, user?.role]
  const outlinePath = '/courses/' + courseId + '/content'
  const lessonPath = '/lessons/' + lessonId
  const mutationKey = ['progress', user?.id, user?.role, courseId]
  const lessonKey = [...mutationKey, lessonId]
  const busy = useIsMutating({ mutationKey: lessonKey }) > 0
  const locked = useIsMutating({ mutationKey }) > 0
  const cache = client.getQueryCache()
  const outlineKey = [...scope, outlinePath]
  // Clearing the cache on session change detaches the original query, even on
  // a later login with the same user id. Never run a queued write in a new session.
  const original = cache.find({ queryKey: outlineKey })
  const current = () => !!original && cache.find({ queryKey: outlineKey }) === original
  const mutation = useMutation({
    mutationKey: lessonKey,
    networkMode: 'always',
    retry: false,
    mutationFn: async (completed: boolean) => {
      if (!current()) throw new Error('Session changed')
      return account.request(lessonPath + '/progress', progressSchema, {
        method: 'PATCH',
        json: { completed },
      })
    },
    onSettled: async (_response, error) => {
      if (!current()) return
      // A lost response may hide a successful write. Refresh even after failure.
      // Only active reads are repeated. Inactive pages are marked stale.
      const denied = accessFailure(error)
      await Promise.all([
        denied
          ? client.resetQueries({ queryKey: outlineKey, exact: true })
          : client.invalidateQueries({ queryKey: outlineKey, exact: true }),
        client.invalidateQueries({
          queryKey: scope,
          predicate: ({ queryKey }) => {
            const path = queryKey[3]
            return (
              path === lessonPath ||
              path === overviewPath ||
              (typeof path === 'string' && path.startsWith('/enrollments/me?'))
            )
          },
        }),
      ])
    },
  })
  // A lesson can disappear independently of the whole course. Recheck only
  // the outline, once per failed read, without refetching the failing lesson.
  useEffect(() => {
    if (accessFailure(lessonError))
      void client.invalidateQueries({
        queryKey: ['course', user?.id, user?.role, outlinePath],
        exact: true,
      })
  }, [client, lessonError, outlinePath, user?.id, user?.role])
  function save(completed: boolean) {
    if (!client.isMutating({ mutationKey })) mutation.mutate(completed)
  }
  return {
    busy,
    locked,
    save,
    requested: mutation.variables,
    error: mutation.error,
    settled: mutation.isSuccess || mutation.isError,
  }
}
