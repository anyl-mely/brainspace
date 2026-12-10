import type { UserRole } from '../auth/auth.types'
import { roleLabel } from '../../locales/vi-labels'
import { useOwnAvatar, useOwnProfile } from './profile-data'
import { ProfileAvatar } from './ProfileAvatar'

export function AccountIdentity({ role }: { role: UserRole }) {
  const profile = useOwnProfile()
  const avatar = useOwnAvatar(profile.data)
  const name = profile.data?.displayName || roleLabel(role)
  return (
    <>
      <ProfileAvatar name={name} src={avatar.data} />
      <span className="hidden min-w-0 max-w-40 text-left sm:block">
        <span className="block truncate" title={name}>
          {name}
        </span>
        {profile.data && (
          <span className="block truncate text-xs font-normal text-slate-500">
            {roleLabel(role)}
          </span>
        )}
      </span>
    </>
  )
}
