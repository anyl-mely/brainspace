const loopbackHosts = ['localhost', '127.0.0.1']

export function getApiBaseUrl(): string {
  const value: unknown = import.meta.env.VITE_API_BASE_URL

  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('VITE_API_BASE_URL is required')
  }

  const url = new URL(value.trim())

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('VITE_API_BASE_URL is invalid')
  }

  // Keep the SameSite=Lax refresh cookie usable with either local Vite address.
  if (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    url.protocol === 'http:' &&
    window.location.protocol === 'http:' &&
    loopbackHosts.includes(url.hostname) &&
    loopbackHosts.includes(window.location.hostname)
  ) {
    url.hostname = window.location.hostname
  }

  return url.href.replace(/\/+$/, '')
}
