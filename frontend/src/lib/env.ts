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

  return url.href.replace(/\/+$/, '')
}
