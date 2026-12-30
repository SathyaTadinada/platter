import { Check, Disc3, House } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'wouter'
import { Stars } from '../../components/Stars'
import type { LibraryItem } from '../../db/db'
import { Cover } from '../../components/Cover'
import { recordHref, type WhoHas } from '../../lib/household'

type Selectable = { selected?: boolean; onSelect?: () => void }

// In select mode a tap toggles the record instead of opening it
function Tap({ href, onSelect, selected, className, children }: Selectable & { href: string; className: string; children: ReactNode }) {
  return onSelect ? (
    <button type="button" onClick={onSelect} aria-pressed={selected} className={`w-full text-left ${className}`}>
      {children}
    </button>
  ) : (
    // a record is a place to go, not a link to drag out (Safari starts a drag on press-and-move)
    <Link href={href} draggable={false} className={className}>
      {children}
    </Link>
  )
}

function Tick({ on }: { on?: boolean }) {
  return (
    <span
      className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${
        on ? 'border-accent bg-accent text-accent-fg' : 'border-white bg-black/30 text-transparent'
      }`}
      aria-hidden
    >
      <Check size={14} strokeWidth={3} />
    </span>
  )
}

// note: an amount or count for the sort; noteDetail goes under it in the list (what it's worth now)
type TileProps = {
  item: LibraryItem
  note?: string
  found?: string // the song or credit a search matched
  noteDetail?: string
  lentTo?: string
  owner?: WhoHas // who has it, when a household's records are shown together
  onPlay?: () => void
  playing?: boolean
} & Selectable

// A house and how many of you have it, or the name of whose it is
const Who = ({ yours, names, short }: WhoHas) => (
  <span title={names} className="inline-flex max-w-full items-center gap-1 align-bottom">
    {yours && <House size={12} className="shrink-0" aria-hidden />}
    <span className="truncate" aria-hidden>
      {short}
    </span>
    <span className="sr-only">{names}</span>
  </span>
)

// Who it's lent to, or else whose it is
const whereabouts = (lentTo?: string, owner?: WhoHas) => (lentTo ? `Lent to ${lentTo}` : owner && <Who {...owner} />)

// On computers, a play can be logged from the collection without opening the record. It shows
// on hover (or keyboard focus); phones have the record page and the shuffle picker instead.
function QuickPlay({ title, onPlay, playing, className }: { title: string; onPlay: () => void; playing?: boolean; className: string }) {
  return (
    <button
      type="button"
      onClick={onPlay}
      disabled={playing}
      aria-label={`Log a play of ${title}`}
      title="Log a play"
      className={`hidden items-center justify-center rounded-full pointer-fine:flex ${className}`}
    >
      <Disc3 size={18} className={playing ? 'animate-spin' : ''} aria-hidden />
    </button>
  )
}

export const coverGrid = 'grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'

// A cover with the title and artist under it, here and on profiles. mark: over the cover's bottom left corner.
// onOpen: for one that opens something on the page instead of having its own.
export function CoverTile({
  item,
  href = '',
  mark,
  selected,
  onSelect,
  onOpen,
  children,
}: Selectable & {
  item: Parameters<typeof Cover>[0]['item'] & { title: string; artist: string }
  href?: string
  onOpen?: () => void
  mark?: ReactNode
  children?: ReactNode
}) {
  return (
    <Tap href={href} selected={selected} onSelect={onSelect ?? onOpen} className="group block">
      <div className="relative">
        <Cover
          item={item}
          className={`aspect-square w-full rounded-xl shadow-sm ring-1 ring-black/5 group-active:scale-[0.98] ${selected ? 'opacity-70 ring-4 ring-accent' : ''}`}
        />
        {onSelect && (
          <span className="absolute top-2 right-2">
            <Tick on={selected} />
          </span>
        )}
        {mark && (
          <span className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-black/65 px-2 py-0.5 text-xs font-medium text-white">
            {mark}
          </span>
        )}
      </div>
      <p className="mt-2 truncate text-sm font-semibold">{item.title}</p>
      <p className="truncate text-sm text-stone-500">{item.artist}</p>
      {children}
    </Tap>
  )
}

export function GridTile({ item, note, found, lentTo, owner, onPlay, playing, selected, onSelect }: TileProps) {
  return (
    <li className="group/tile relative min-w-0">
      <CoverTile item={item} href={recordHref(item)} mark={whereabouts(lentTo, owner)} selected={selected} onSelect={onSelect}>
        {found && <p className="mt-0.5 line-clamp-2 text-xs font-medium">{found.replace(' · ', '\u00a0· ')}</p>}
        {note && <p className="text-sm font-medium tabular-nums">{note}</p>}
      </CoverTile>
      {onPlay && !onSelect && (
        // over the cover's bottom right corner, outside the link so it doesn't open the record
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-square">
          <QuickPlay
            title={item.title}
            onPlay={onPlay}
            playing={playing}
            className={`pointer-events-auto absolute right-2 bottom-2 size-9 transition-colors ${playing ? 'bg-black/65 text-white' : 'text-transparent group-hover/tile:bg-black/65 group-hover/tile:text-white hover:bg-black/80! focus-visible:bg-black/65 focus-visible:text-white'}`}
          />
        </div>
      )}
    </li>
  )
}

export function ListRow({ item, note, found, noteDetail, lentTo, owner, onPlay, playing, selected, onSelect }: TileProps) {
  const meta = [item.year || null, item.format].filter(Boolean).join(' · ')
  return (
    // the whole row lights up on hover, the play button with it, so it reads as part of the row
    <li className="group/tile flex items-center hover:bg-stone-50 dark:hover:bg-stone-800/50">
      <Tap
        href={recordHref(item)}
        selected={selected}
        onSelect={onSelect}
        className={`flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 active:bg-stone-100 dark:active:bg-stone-800 ${selected ? 'bg-accent-50 dark:bg-accent/10' : ''}`}
      >
        {onSelect && <Tick on={selected} />}
        <Cover item={item} small className="size-14 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{item.title}</p>
          <p className="truncate text-sm text-stone-600 dark:text-stone-400">{item.artist}</p>
          {found && <p className="truncate text-xs font-medium">{found}</p>}
          {meta && <p className="truncate text-xs text-stone-500">{meta}</p>}
          {(owner || lentTo) && (
            <p className="truncate text-xs font-medium text-accent-700 dark:text-accent-400">{whereabouts(lentTo, owner)}</p>
          )}
        </div>
        {note ? (
          <span className="shrink-0 text-right tabular-nums">
            <span className="block text-sm font-semibold">{note}</span>
            {noteDetail && <span className="block text-xs text-stone-500">{noteDetail}</span>}
          </span>
        ) : (
          item.rating > 0 && (
            <span className="shrink-0">
              <Stars value={item.rating} size={12} />
            </span>
          )
        )}
      </Tap>
      {onPlay && !onSelect && (
        <QuickPlay
          title={item.title}
          onPlay={onPlay}
          playing={playing}
          className={`mr-2 size-9 shrink-0 hover:bg-stone-200 hover:text-stone-900 dark:hover:bg-stone-700 dark:hover:text-stone-100 ${playing ? 'text-stone-500' : 'text-transparent group-hover/tile:text-stone-500 focus-visible:text-stone-500'}`}
        />
      )}
    </li>
  )
}

export function LoadMore({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef(onVisible)
  cb.current = onVisible
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && cb.current(), { rootMargin: '600px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className="h-10" aria-hidden />
}
