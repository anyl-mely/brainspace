import { useCallback, useEffect, useRef } from 'react'
import { useBlocker, useNavigate } from 'react-router'

export function useCourseNavigation(dirty: boolean, busy: boolean) {
  const navigate = useNavigate()
  const allowSavedNavigation = useRef(false)
  const shouldBlock = useCallback(
    () => (dirty || busy) && !allowSavedNavigation.current,
    [dirty, busy],
  )
  const blocker = useBlocker(shouldBlock)
  useEffect(() => {
    if (!dirty && !busy) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])
  function navigateAfterSave(destination: string) {
    allowSavedNavigation.current = true
    try {
      if (blocker.state === 'blocked') blocker.reset()
      void navigate(destination)
    } finally {
      allowSavedNavigation.current = false
    }
  }
  return { blocker, navigateAfterSave }
}
