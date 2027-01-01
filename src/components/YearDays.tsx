import { ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { hoursText, plural } from '../lib/format'
import { sidesLabel } from '../lib/sides'
import { formatDay, localDate } from '../lib/time'
import { dayShades, type DayPlays } from '../lib/yearReview'
import { Sheet } from './Sheet'
import { RecordRow } from './stats'
import { List, wordsClass } from './ui'

// none, then the palest to the strongest
const SHADES = ['bg-stone-200/70 dark:bg-stone-800', 'bg-accent/35', 'bg-accent/55', 'bg-accent/75', 'bg-accent']

const NEAR = 24 // px from a day that still counts as pointing at it

// The first day of the week here, as Date.getDay() counts it
function weekStart(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } }
    return (locale.getWeekInfo?.().firstDay ?? 7) % 7
  } catch {
    return 0
  }
}

const daysOf = (year: number, month: number) =>
  Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, d) => localDate(new Date(year, month, d + 1).getTime()))

function dayText(day: string, played?: DayPlays): string {
  const date = new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  if (!played) return `${date} · No plays`
  // the rest of a record started the day before has hours, but isn't another play
  return [date, played.plays > 0 && plural(played.plays, 'play'), `${hoursText(played.seconds / 3600)} hours`].filter(Boolean).join(' · ')
}

// A year as twelve small months, each day shaded by how much was played next to the year's other days.
// Pointing at a day says what was played on it, and clicking it lists the records.
export function YearDays({ year, plays }: { year: number; plays: Map<string, DayPlays> }) {
  const grid = useRef<HTMLDivElement>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const pressed = useRef<string | null>(null) // what was picked before this press
  const start = weekStart()
  const today = localDate(Date.now())
  const months = useMemo(() => Array.from({ length: 12 }, (_, m) => daysOf(year, m)), [year])
  const { shade, key } = useMemo(() => dayShades([...plays.values()].map((d) => d.plays)), [plays])

  // another year starts with nothing picked
  const day = picked?.startsWith(String(year)) ? picked : null
  const played = day ? plays.get(day) : undefined
  const counted = [...plays.values()].filter((d) => d.plays > 0)

  // The day under the pointer, or the closest one: they're too small for a finger
  function dayAt(e: { clientX: number; clientY: number }): string | null {
    let best: string | null = null
    let least = NEAR
    for (const el of grid.current!.querySelectorAll<HTMLElement>('[data-day]')) {
      const r = el.getBoundingClientRect()
      const away = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom))
      if (away < least) {
        least = away
        best = el.dataset.day!
      }
    }
    return best
  }

  const openDay = (d: string | null) => d && plays.has(d) && setOpen(d)

  function onPointer(e: PointerEvent) {
    if (e.type === 'pointerdown') pressed.current = day
    const at = dayAt(e)
    if (at || e.pointerType === 'mouse') setPicked(at)
  }

  function onKeyDown(e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
    if (step) {
      e.preventDefault()
      const days = months.flat().filter((d) => d <= today)
      const from = day ? days.indexOf(day) : -1
      // starts from the last day played
      const first = [...plays.keys()].sort().at(-1) ?? days.at(-1)!
      setPicked(from < 0 ? first : days[Math.min(days.length - 1, Math.max(0, from + step))])
    } else if (e.key === 'Enter' && e.target === e.currentTarget) openDay(day)
  }

  return (
    <>
      <p className="mb-3 flex h-5 items-center text-sm" aria-live="polite">
        {!day ? (
          <span className="text-stone-500">
            {plural(
              counted.reduce((n, d) => n + d.plays, 0),
              'play',
            )}{' '}
            on {plural(counted.length, 'day')}
          </span>
        ) : played ? (
          <button type="button" onClick={() => setOpen(day)} className={`${wordsClass} inline-flex items-center gap-1 font-medium`}>
            {dayText(day, played)}
            <ChevronRight size={16} className="text-stone-400" />
          </button>
        ) : (
          <span className="font-medium">{dayText(day)}</span>
        )}
      </p>
      <div
        ref={grid}
        role="group"
        aria-label={`Days of ${year}`}
        tabIndex={0}
        className="grid touch-pan-y grid-cols-3 gap-x-4 gap-y-4 rounded-sm outline-offset-4 select-none sm:grid-cols-4"
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setPicked(null)}
        // a finger that turned out to be scrolling
        onPointerCancel={() => setPicked(pressed.current)}
        onClick={(e) => {
          const at = dayAt(e)
          // a finger picks a day first, and opens it when it's tapped again
          if ((e.nativeEvent as globalThis.PointerEvent).pointerType === 'mouse' || at === pressed.current) openDay(at)
        }}
        onKeyDown={onKeyDown}
      >
        {months.map((days, m) => {
          const first = new Date(year, m, 1)
          const total = days.reduce((n, d) => n + (plays.get(d)?.plays ?? 0), 0)
          return (
            <div key={m} role="img" aria-label={`${first.toLocaleDateString(undefined, { month: 'long' })}: ${plural(total, 'play')}`}>
              <p className="mb-1 text-[0.6875rem] text-stone-500">{first.toLocaleDateString(undefined, { month: 'short' })}</p>
              <div className="grid grid-cols-7 gap-0.5">
                {days.map((d, i) => (
                  <span
                    key={d}
                    data-day={d <= today ? d : undefined}
                    style={i ? undefined : { gridColumnStart: ((first.getDay() - start + 7) % 7) + 1 }}
                    className={`aspect-square rounded-[2px] ${SHADES[shade(plays.get(d)?.plays ?? 0)]} ${d > today ? 'opacity-40' : ''} ${
                      plays.has(d) ? 'cursor-pointer' : ''
                    } ${d === day ? 'outline-2 outline-stone-900 dark:outline-white' : ''}`}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
      <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-stone-500 tabular-nums">
        Plays
        {key.map(({ level, from, to }) => (
          <span key={level} className="inline-flex items-center gap-1">
            <span className={`size-3 rounded-[2px] ${SHADES[level]}`} />
            {from === to ? from : `${from}–${to}`}
          </span>
        ))}
      </p>
      {open && plays.has(open) && <DaySheet day={open} played={plays.get(open)!} onClose={() => setOpen(null)} />}
    </>
  )
}

function DaySheet({ day, played, onClose }: { day: string; played: DayPlays; onClose: () => void }) {
  const here = played.records.filter((r) => r.item)
  const gone = played.records.length - here.length
  return (
    <Sheet title={formatDay(day)} width="md" background="page" bodyClassName="space-y-3 p-4" onClose={onClose}>
      {here.length > 0 && (
        <List>
          {here.map(({ item, plays, sides }) => (
            <li key={item!.instanceId}>
              <RecordRow item={item!} detail={sides && `${item!.artist} · ${sidesLabel(sides)}`}>
                {plays > 0 && (
                  <span className="text-sm font-medium text-stone-600 tabular-nums dark:text-stone-300">{plural(plays, 'play')}</span>
                )}
              </RecordRow>
            </li>
          ))}
        </List>
      )}
      {gone > 0 && <p className="px-1 text-sm text-stone-500">{plural(gone, 'record')} no longer in your collection</p>}
    </Sheet>
  )
}
