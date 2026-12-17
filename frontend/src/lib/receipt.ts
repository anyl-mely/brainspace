export async function receiptUuid(parts: string[]) {
  const input = JSON.stringify(parts)
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)),
    0,
    16,
  )
  bytes[6] = (bytes[6] & 15) | 128
  bytes[8] = (bytes[8] & 63) | 128
  const s = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-')
}
