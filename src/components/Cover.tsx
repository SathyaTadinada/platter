import { Disc3 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { LibraryItem } from '../db/db'
import { still } from '../lib/motion'
import { dropOut, joinIn, spinner } from '../lib/spin'

// covers already shown since the app opened, which don't fade in again
const seen = new Set<string>()

// A cover, over a disc that turns while it loads if that takes a while. No cover, or one that can't be
// had, leaves the disc still.
export function Cover({
  item,
  className = '',
  small,
}: {
  item: Pick<LibraryItem, 'cover' | 'thumb'>
  className?: string
  small?: boolean
}) {
  const [, setLoaded] = useState<string>()
  const [broken, setBroken] = useState<string>()
  const wanted = small ? (item.thumb ?? item.cover) : (item.cover ?? item.thumb)
  const src = wanted === broken ? undefined : wanted
  const disc = useRef<SVGSVGElement>(null)
  const loading = Boolean(src && !seen.has(src))

  useEffect(() => {
    if (!loading || !disc.current || still()) return
    const spin = spinner(disc.current)
    // covers further down don't load until they're near, so only the ones on screen turn
    const watcher = new IntersectionObserver((changes) => {
      if (changes.at(-1)!.isIntersecting) return joinIn(spin)
      dropOut(spin)
      spin.cancel()
    })
    watcher.observe(disc.current)
    return () => {
      watcher.disconnect()
      dropOut(spin)
      spin.stop()
    }
  }, [loading])

  return (
    <div className={`relative flex items-center justify-center overflow-hidden bg-stone-200 text-stone-400 dark:bg-stone-800 ${className}`}>
      <Disc3 ref={disc} size={small ? 20 : 40} className={src ? 'opacity-40' : ''} aria-hidden />
      {src && (
        <img
          key={src}
          // one shown before is drawn with the page, rather than a moment later
          loading={loading ? 'lazy' : 'eager'}
          decoding={loading ? 'async' : 'sync'}
          src={src}
          alt=""
          onLoad={() => {
            seen.add(src)
            setLoaded(src)
          }}
          onError={() => setBroken(src)}
          className={`absolute inset-0 size-full object-cover transition-opacity duration-200 ${loading ? 'opacity-0' : ''}`}
        />
      )}
    </div>
  )
}
