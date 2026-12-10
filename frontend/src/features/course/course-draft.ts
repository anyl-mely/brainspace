import { useEffect, useState } from 'react'

export function useCourseDraft<T extends Record<string, string>>(
  initial: T,
  onDirtyChange?: (dirty: boolean) => void,
) {
  const source = JSON.stringify(initial)
  const [state, setState] = useState(() => ({
    source,
    baseline: initial,
    values: initial,
    syncPending: false,
  }))
  const dirty = JSON.stringify(state.values) !== JSON.stringify(state.baseline)
  if (source !== state.source) {
    // Only replace a pristine form. A dirty draft retains its original baseline.
    setState(
      dirty
        ? { ...state, source, syncPending: true }
        : { source, baseline: initial, values: initial, syncPending: false },
    )
  }
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])
  function update<K extends keyof T>(field: K, value: T[K]) {
    setState((previous) => {
      const values = { ...previous.values, [field]: value }
      if (JSON.stringify(values) === JSON.stringify(previous.baseline) && previous.syncPending)
        return { source, baseline: initial, values: initial, syncPending: false }
      return { ...previous, values }
    })
  }
  function markSaved(values: T) {
    setState((previous) => ({ ...previous, baseline: values, values, syncPending: false }))
    onDirtyChange?.(false)
  }
  return { values: state.values, dirty, update, markSaved }
}
