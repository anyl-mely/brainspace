import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLocalObjectStorage } from '../src/storage/object-storage.js'
import {
  normalizeAvatar,
  MAX_AVATAR_INPUT,
  AVATAR_SIZE,
} from '../src/modules/account/avatar-image.js'
import { avatarObjectKey, managedAvatarVersion } from '../src/modules/account/avatar.service.js'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'brainspace-avatar-test-'))
})
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})
const png = () =>
  sharp({ create: { width: 24, height: 48, channels: 3, background: '#4f46e5' } })
    .png()
    .toBuffer()

describe('Private object storage', () => {
  it('writes immutable objects, reads bytes, and deletes idempotently', async () => {
    const store = createLocalObjectStorage(root)
    const key = 'avatars/owner/avatar.webp'
    const content = Buffer.from('first')
    await store.put(key, content)
    await expect(store.put(key, Buffer.from('second'))).rejects.toThrow()
    expect(await store.read(key, 100)).toEqual(content)
    await store.remove(key)
    await store.remove(key)
    expect(await store.read(key, 100)).toBeNull()
  })
  it('rejects traversal, absolute keys and backslashes before touching storage', async () => {
    const store = createLocalObjectStorage(root)
    for (const key of [
      '../escape.webp',
      '/etc/passwd',
      'avatars/../a',
      'avatars\\a',
      'C:/secret',
      'avatars//a',
      'avatars/.hidden',
    ]) {
      await expect(store.put(key, Buffer.from('x'))).rejects.toThrow('Invalid storage key')
      await expect(store.read(key, 100)).rejects.toThrow('Invalid storage key')
      await expect(store.remove(key)).rejects.toThrow('Invalid storage key')
    }
  })
  it('enforces the bounded read contract', async () => {
    const store = createLocalObjectStorage(root)
    await store.put('avatars/owner/file.webp', Buffer.alloc(5))
    await expect(store.read('avatars/owner/file.webp', 4)).rejects.toThrow()
  })
  it('derives keys from verified owner and version, not external URLs', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const version = '00000000-0000-4000-8000-000000000002'
    expect(managedAvatarVersion(`/api/v1/users/me/avatar/${version}`)).toBe(version)
    expect(managedAvatarVersion('https://example.test/avatar.png')).toBeNull()
    expect(managedAvatarVersion('/api/v1/users/me/avatar/../secret')).toBeNull()
    expect(avatarObjectKey(id, version)).toBe(`avatars/${id}/${version}.webp`)
    expect(() => avatarObjectKey('../escape', version)).toThrow()
  })
})

describe('Avatar image normalization', () => {
  it('decodes and re-encodes valid PNG as a bounded square WebP', async () => {
    const output = await normalizeAvatar(await png(), 'image/png')
    expect(await sharp(output).metadata()).toMatchObject({
      format: 'webp',
      width: AVATAR_SIZE,
      height: AVATAR_SIZE,
    })
  })
  it('accepts JPEG and removes EXIF metadata', async () => {
    const input = await sharp(await png())
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer()
    expect((await sharp(input).metadata()).exif).toBeDefined()
    const output = await normalizeAvatar(input, 'image/jpeg')
    expect((await sharp(output).metadata()).exif).toBeUndefined()
  })
  it('accepts WebP', async () => {
    const input = await sharp(await png())
      .webp()
      .toBuffer()
    expect((await sharp(await normalizeAvatar(input, 'image/webp')).metadata()).format).toBe('webp')
  })
  it('rejects unsupported media and disguised or truncated images', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
    await expect(normalizeAvatar(svg, 'image/svg+xml')).rejects.toMatchObject({ status: 415 })
    await expect(normalizeAvatar(svg, 'image/png')).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_AVATAR',
    })
    await expect(normalizeAvatar(await png(), 'image/jpeg')).rejects.toMatchObject({ status: 400 })
    await expect(normalizeAvatar((await png()).subarray(0, 12), 'image/png')).rejects.toMatchObject(
      { status: 400 },
    )
  })
  it('rejects oversized payloads and images over the pixel budget', async () => {
    await expect(
      normalizeAvatar(Buffer.alloc(MAX_AVATAR_INPUT + 1), 'image/png'),
    ).rejects.toMatchObject({ status: 413 })
    // Flat-color PNG stays below the byte limit while exceeding the decoded pixel budget.
    const big = await sharp({
      create: { width: 4000, height: 4000, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer()
    await expect(normalizeAvatar(big, 'image/png')).rejects.toMatchObject({ status: 400 })
  })
})
