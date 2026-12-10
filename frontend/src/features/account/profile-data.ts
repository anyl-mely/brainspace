import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { useAccount } from '../auth/account.context'
import { useAuth } from '../auth/auth.context'
import { accountUserSchema, type AccountUser } from '../auth/account.api'

export const MAX_AVATAR_INPUT = 2 * 1024 * 1024
const MAX_BASE64 = 4 * Math.ceil((256 * 1024) / 3)
const prefix = '/api/v1/users/me/avatar/'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const ownProfileKey = (id: string | undefined) => ['account', id, 'profile'] as const
export function managedAvatarVersion(value: string | null | undefined): string | null {
  if (!value?.startsWith(prefix)) return null
  const version = value.slice(prefix.length)
  return uuid.test(version) ? version : null
}
export function avatarFileError(file: Pick<File, 'type' | 'size'>): string | null {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    return 'Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.'
  if (file.size === 0) return 'Tệp ảnh không có dữ liệu.'
  if (file.size > MAX_AVATAR_INPUT) return 'Ảnh không được vượt quá 2 MB.'
  return null
}
const avatarSchema = z.object({
  contentType: z.literal('image/webp'),
  base64: z
    .string()
    .min(4)
    .max(MAX_BASE64)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
})

export function useOwnProfile() {
  const auth = useAuth()
  const account = useAccount()
  return useQuery({
    queryKey: ownProfileKey(auth.user?.id),
    queryFn: async ({ signal }) => {
      const user = await account.request('/users/me', accountUserSchema, { signal })
      if (user.id !== auth.user?.id) throw new Error('Unexpected profile identity.')
      return user
    },
    enabled: auth.status === 'authenticated',
  })
}

export function useOwnAvatar(user: AccountUser | undefined) {
  const auth = useAuth()
  const account = useAccount()
  const owner = auth.user?.id
  const version = user?.id === owner ? managedAvatarVersion(user?.avatarUrl) : null
  return useQuery({
    queryKey: ['account', owner, 'avatar', version],
    queryFn: async ({ signal }) => {
      if (!version) return null
      const result = await account.request(`/users/me/avatar/${version}`, avatarSchema, { signal })
      return `data:image/webp;base64,${result.base64}`
    },
    enabled: auth.status === 'authenticated' && version !== null,
  })
}
