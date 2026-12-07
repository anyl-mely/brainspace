// Local liveness source; no database query at this stage.
export function readServiceHealth() {
  return {
    status: 'ok' as const,
    service: 'brainspace-api' as const,
  }
}
