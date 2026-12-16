import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useAccount } from '../auth/account.context'
import { attemptKey, attempts, attemptSchema, useAttemptAction, useMarkers } from './attempt-data'
import { endpoint, post, quizReceipt, useScope } from './quiz-data'

export function useStart(operation: 'start' | 'retry' = 'start') {
  const account = useAccount()
  const client = useQueryClient()
  const scope = useScope()
  const navigate = useNavigate()
  const { values, limited, remember } = useMarkers(operation)
  const retry = operation === 'retry'
  const action = useAttemptAction<string>()
  const [opening, setOpening] = useState(false)
  const [{ current, recovering }, select] = useState({ current: '', recovering: false })
  const busy = opening || action.busy
  function send(sourceId: string, lookup = false) {
    if (busy) return
    const requestKey = values[sourceId] ?? crypto.randomUUID()
    select({ current: sourceId, recovering: !!values[sourceId] })
    void action.run(
      async (signal) => {
        const expected = await quizReceipt([
          retry ? 'quiz-retry/v1' : 'quiz-attempt/v1',
          scope[1]!,
          sourceId,
          requestKey,
        ])
        signal.throwIfAborted()
        if (!lookup) remember(sourceId, requestKey)
        const schema = attemptSchema(expected).refine(
          (a) => retry || a.quizId === null || a.quizId === sourceId,
        )
        const receipt = lookup
          ? await account.request(attempts + expected, schema, { signal, retryUnauthorized: false })
          : await account.request(
              retry ? attempts + sourceId + '/retry' : endpoint + '/' + sourceId + '/attempts',
              schema,
              {
                ...post,
                json: { requestKey },
                signal,
              },
            )
        return receipt.id
      },
      (id) => {
        setOpening(true)
        remember(sourceId)
        void client.invalidateQueries({ queryKey: attemptKey(scope, id), exact: true })
        void navigate('/app' + attempts + id)
      },
    )
  }
  return { values, limited, busy, current, recovering, error: action.error, send }
}
