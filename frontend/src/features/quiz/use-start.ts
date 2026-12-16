import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useAccount } from '../auth/account.context'
import { attemptKey, attempts, attemptSchema, useAttemptAction, useMarkers } from './attempt-data'
import { endpoint, post, quizReceipt, useScope } from './quiz-data'

export function useStart() {
  const account = useAccount()
  const client = useQueryClient()
  const scope = useScope()
  const navigate = useNavigate()
  const { values, limited, remember } = useMarkers('start')
  const action = useAttemptAction<string>()
  const [opening, setOpening] = useState(false)
  const [{ current, recovering }, select] = useState({ current: '', recovering: false })
  const busy = opening || action.busy
  function send(quizId: string, lookup = false) {
    if (busy) return
    const requestKey = values[quizId] ?? crypto.randomUUID()
    select({ current: quizId, recovering: !!values[quizId] })
    void action.run(
      async (signal) => {
        const expected = await quizReceipt(['quiz-attempt/v1', scope[1]!, quizId, requestKey])
        signal.throwIfAborted()
        if (!lookup) remember(quizId, requestKey)
        const schema = attemptSchema(expected).refine(
          (a) => a.quizId === null || a.quizId === quizId,
        )
        const receipt = lookup
          ? await account.request(attempts + expected, schema, { signal, retryUnauthorized: false })
          : await account.request(endpoint + '/' + quizId + '/attempts', schema, {
              ...post,
              json: { requestKey },
              signal,
            })
        return receipt.id
      },
      (id) => {
        setOpening(true)
        remember(quizId)
        void client.invalidateQueries({ queryKey: attemptKey(scope, id), exact: true })
        void navigate('/app' + attempts + id)
      },
    )
  }
  return { values, limited, busy, current, recovering, error: action.error, send }
}
