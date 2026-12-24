import { Disc3 } from 'lucide-react'
import { useState } from 'react'
import type { LibraryItem } from '../db/db'

// covers already shown since the app opened, which don't fade in again
const seen = new Set<string>()

export function Cover({
  item,
  className = '',
  small,
}: {
  item: Pick<LibraryItem, 'cover' | 'thumb'>
  className?: string
  small?: boolean
}) {
  const src = small ? (item.thumb ?? item.cover) : (item.cover ?? item.thumb)
  const [, setLoaded] = useState<string>()
  return (
    <div className={`relative flex items-center justify-center overflow-hidden bg-stone-200 text-stone-400 dark:bg-stone-800 ${className}`}>
      <Disc3 size={small ? 20 : 40} className={src ? 'opacity-40' : ''} aria-hidden />
      {src && (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => {
            seen.add(src)
            setLoaded(src)
          }}
          className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${seen.has(src) ? '' : 'opacity-0'}`}
        />
      )}
    </div>
  )
}
