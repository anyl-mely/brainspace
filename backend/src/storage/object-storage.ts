import { mkdir, open, rm } from 'node:fs/promises'
import { dirname, isAbsolute, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'

// Private object bytes only. The feature owns authorization and metadata.
export interface ObjectStorage {
  put(key: string, content: Buffer): Promise<void>
  read(key: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer | null>
  remove(key: string): Promise<void>
}

function missing(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

export function createLocalObjectStorage(directory: string): ObjectStorage {
  const root = resolve(directory)
  function file(key: string) {
    const segments = key.split('/')
    if (
      key.length > 300 ||
      segments.some((segment) => !/^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)?$/.test(segment))
    ) {
      throw new Error('Invalid storage key.')
    }
    const target = resolve(root, ...segments)
    if (!target.startsWith(root + sep)) throw new Error('Invalid storage key.')
    return target
  }
  return {
    async put(key, content) {
      const target = file(key)
      await mkdir(dirname(target), { recursive: true, mode: 0o700 })
      // The key is immutable. Never overwrite an existing object.
      const handle = await open(target, 'wx', 0o600)
      try {
        try {
          await handle.writeFile(content)
          await handle.sync()
        } finally {
          await handle.close()
        }
      } catch (error) {
        await rm(target, { force: true }).catch(() => undefined)
        throw error
      }
    },
    async read(key, maxBytes, signal) {
      if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new Error('Invalid read limit.')
      const target = file(key)
      try {
        const handle = await open(target, 'r')
        try {
          const stat = await handle.stat()
          if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid stored object size.')
          const bytes = await handle.readFile(signal ? { signal } : undefined)
          if (bytes.length > maxBytes) throw new Error('Invalid stored object size.')
          return bytes
        } finally {
          await handle.close()
        }
      } catch (error) {
        if (missing(error)) return null
        throw error
      }
    },
    async remove(key) {
      await rm(file(key), { force: true })
    },
  }
}

export function createObjectStorage(nodeEnv: 'development' | 'test' | 'production'): ObjectStorage {
  // Tests must never use development or production objects.
  if (nodeEnv === 'test')
    return createLocalObjectStorage(resolve(tmpdir(), `brainspace-storage-test-${randomUUID()}`))
  const configured = process.env.STORAGE_LOCAL_ROOT?.trim()
  if (configured && !isAbsolute(configured)) throw new Error('STORAGE_LOCAL_ROOT must be absolute.')
  if (nodeEnv === 'production' && !configured)
    throw new Error('Production requires a configured persistent private storage root.')
  return createLocalObjectStorage(configured || resolve(process.cwd(), 'uploads', 'objects'))
}
