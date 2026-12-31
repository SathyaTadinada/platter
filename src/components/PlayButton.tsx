import { Haptic } from './Haptic'
import { ChevronRight, Disc3 } from 'lucide-react'
import { useState } from 'react'
import type { Track } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { useListening, useLogPlay } from '../hooks/plays'
import type { PlayedSides } from '../lib/plays'
import { discsOf, hasSides, sidesOf } from '../lib/sides'
import { recordSeconds } from '../lib/stylus'
import { dayAgo } from '../lib/time'
import { Menu, MenuArrow } from './Menu'
import { PlaysSheet } from './PlaysSheet'

// "Played 3 times, last yesterday"
function usePlaySummary(item: LibraryItem) {
  const plays = useListening()
  const row = (item.owner ? plays?.theirs : plays?.rows)?.find((r) => r.item.instanceId === item.instanceId)
  const count = row?.count ?? 0
  const last = row?.last && dayAgo(row.last)
  if (!count) return { count, text: last ? `Last played ${last}` : 'No plays yet' }
  const times = count === 1 ? 'once' : `${count} times`
  return { count, text: `Played ${times}${last ? `, last ${last}` : ''}` }
}

export function PlaySummary({ item, className }: { item: LibraryItem; className?: string }) {
  return <p className={className}>{usePlaySummary(item).text}</p>
}

// A menu for logging only some of a record's sides, so the stylus and scrobbles count what was actually
// played. Nothing for a record without them. It's there before the tracklist is, so it doesn't pop in late.
export function SidesMenu({
  format,
  tracklist,
  failed,
  disabled,
  onPick,
  className = '',
  inSheet,
}: {
  format: string
  tracklist?: Track[]
  failed?: boolean // the tracklist couldn't be had
  disabled: boolean
  onPick: (sides: PlayedSides) => void
  className?: string
  inSheet?: boolean
}) {
  if (!hasSides(format, tracklist)) return null
  const sides = sidesOf(tracklist)
  return (
    <Menu
      label="Log some sides"
      align={inSheet ? 'right' : 'left'}
      short={inSheet}
      buttonClassName={`relative inline-flex items-center border-l border-white/20 after:absolute after:inset-x-0 after:-inset-y-0.5 dark:border-black/15 ${fill} ${className}`}
      button={<MenuArrow />}
      items={
        tracklist
          ? [...discsOf(sides), ...sides.map((s) => [s])].map((s) => ({
              label: s.length === 1 ? `Side ${s[0]}` : `Sides ${s.join(' and ')}`,
              disabled,
              onSelect: () => onPick({ sides: s, seconds: recordSeconds(tracklist, s).seconds }),
            }))
          : [{ label: failed ? 'Couldn’t load the sides' : 'Loading sides…', disabled: true, onSelect: () => {} }]
      }
    />
  )
}

const fill = 'bg-stone-900 text-white transition-colors disabled:opacity-40 dark:bg-accent dark:text-accent-fg'

// The whole record in one tap, or some of its sides from the menu
export function PlayButton({ item, tracklist, failed }: { item: LibraryItem; tracklist?: Track[]; failed?: boolean }) {
  const { log, busy } = useLogPlay()
  const { count, text } = usePlaySummary(item)
  const [listing, setListing] = useState(false)
  const split = hasSides(item.format, tracklist)
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center">
        <button
          type="button"
          disabled={busy}
          onClick={() => log(item)}
          className={`relative inline-flex min-h-10 items-center gap-2 text-sm font-semibold active:scale-95 after:absolute after:inset-x-0 after:-inset-y-0.5 ${fill} ${split ? 'rounded-l-xl px-3.5' : 'rounded-xl px-3.5'}`}
        >
          <Disc3 size={18} className={busy ? 'animate-spin' : ''} aria-hidden />
          Log a play
          <Haptic />
        </button>
        <SidesMenu
          format={item.format}
          tracklist={tracklist}
          failed={failed}
          disabled={busy}
          onPick={(s) => log(item, s)}
          className="min-h-10 rounded-r-xl px-3.5"
        />
      </div>
      {count ? (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setListing(true)}
          className="-my-2 inline-flex min-h-11 items-center gap-0.5 text-left text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        >
          {text}
          <ChevronRight size={16} className="shrink-0" aria-hidden />
        </button>
      ) : (
        <span className="text-sm text-stone-500">{text}</span>
      )}
      {listing && <PlaysSheet item={item} count={count} onClose={() => setListing(false)} />}
    </div>
  )
}
