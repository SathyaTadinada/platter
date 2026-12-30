import { Gift } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button, Notice } from '../../components/ui'
import type { ProfileItem } from '../../lib/profile'
import type { useGifts } from './useGifts'

type Reserving = ReturnType<typeof useGifts>

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

// Above a wantlist that takes reservations: starts and stops, with anything reserved that's been taken off it
export function GiftBar({ username, reserving }: { username: string; reserving: Reserving }) {
  const { gifts, busy, start, stop, gone, takeBack } = reserving
  return (
    <div className="mb-4 space-y-3">
      <Button variant="secondary" size="sm" disabled={busy === true} aria-pressed={Boolean(gifts)} onClick={gifts ? stop : start}>
        <Gift size={18} aria-hidden />
        {gifts ? 'Done' : 'Reserve a gift'}
      </Button>
      {gone.map(({ release, title }) => (
        <Notice key={release} tone="warn">
          {title} isn’t on {username}’s wantlist anymore.{' '}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => takeBack(release)}
            className="font-semibold underline underline-offset-2"
          >
            Stop reserving it
          </button>
        </Notice>
      ))}
    </div>
  )
}

// What goes with one record while reserving: over its cover, and under its title
export function giftOn(
  { gifts, busy, reserve, takeBack }: Reserving,
  key: string,
  item: ProfileItem,
): { mark?: string; under?: ReactNode } {
  if (!gifts) return {}
  const mine = gifts.mine.find((m) => m.release === item.id)
  if (!mine && gifts.taken.includes(item.id)) return { mark: 'Taken' }
  return {
    mark: mine && `Yours until ${day(mine.until)}`,
    under: (
      <Button
        haptic
        variant="secondary"
        size="sm"
        className="mt-2 w-full"
        disabled={busy !== null}
        onClick={() => (mine ? takeBack(item.id) : reserve(key, item))}
      >
        <span>
          {mine ? 'Undo' : 'I’m getting this'}
          <span className="sr-only">, {item.title}</span>
        </span>
      </Button>
    ),
  }
}
