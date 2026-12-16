import { useSyncExternalStore } from 'react'

// One outstanding turn per owner/conversation in this tab. Only the UUID is
// retained across navigation or a reload, never the draft or provider consent.
const prefix = 'brainspace:tutor:pending:'
const memory = new Map<string, string>()
const listeners = new Set<() => void>()

export function turnScope(owner: string, conversation: string) {
  return prefix + owner + ':' + conversation.toLowerCase()
}

export function pendingKey(scope: string) {
  try {
    return sessionStorage.getItem(scope) ?? memory.get(scope)
  } catch {
    return memory.get(scope)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePendingKey(scope: string) {
  return useSyncExternalStore(subscribe, () => pendingKey(scope))
}

export function startTurn(scope: string, key: string) {
  if (pendingKey(scope)) return false
  try {
    sessionStorage.setItem(scope, key)
  } catch {
    memory.set(scope, key)
  }
  listeners.forEach((listener) => listener())
  return true
}

export function clearTurn(scope: string, expected?: string) {
  // A late completion must not clear a newer turn after an explicit abandonment.
  if (expected && pendingKey(scope) !== expected) return
  memory.delete(scope)
  try {
    sessionStorage.removeItem(scope)
  } catch {
    /* Storage is unavailable in this tab. */
  }
  listeners.forEach((listener) => listener())
}

export function clearOwnerTurns(owner: string) {
  const scopes = new Set(memory.keys())
  try {
    for (const scope of Object.keys(sessionStorage)) scopes.add(scope)
  } catch {
    /* memory only */
  }
  for (const scope of scopes) if (scope.startsWith(prefix + owner + ':')) clearTurn(scope)
}
