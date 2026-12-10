import { useState } from 'react'
import { Avatar } from '../../components/ui/primitives'
import { cx } from '../../components/ui/styles'

type Props = { name: string; src?: string | null | undefined; size?: 'md' | 'lg' }
function AvatarImage({ name, src, size = 'md' }: Props & { src: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <Avatar name={name} size={size} />
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className={cx(
        'shrink-0 rounded-full border border-slate-200 object-cover',
        size === 'lg' ? 'size-24' : 'size-10',
      )}
      onError={() => setFailed(true)}
    />
  )
}
export function ProfileAvatar({ name, src, size = 'md' }: Props) {
  // Accept only authenticated normalized image data or a local preview.
  if (!src || (!src.startsWith('data:image/webp;base64,') && !src.startsWith('blob:')))
    return <Avatar name={name} size={size} />
  return <AvatarImage key={src} name={name} src={src} size={size} />
}
