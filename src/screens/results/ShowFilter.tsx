import type { ReleaseCard } from '../../lib/format'
import type { Ownership } from '../../lib/ownership'

export type Show = 'all' | 'mine' | 'other' | 'new'

export const kindOf = (o?: Ownership): Exclude<Show, 'all'> => (o?.exactCopies ? 'mine' : o?.otherPressings ? 'other' : 'new')

// Narrow a long list down by what's already in the collection; only shown when it helps
export function ShowFilter({
  cards,
  own,
  value,
  onChange,
}: {
  cards: ReleaseCard[]
  own?: Map<number, Ownership>
  value: Show
  onChange: (s: Show) => void
}) {
  if (!own || cards.length < 4) return null
  const count = (k: Show) => (k === 'all' ? cards.length : cards.filter((c) => kindOf(own.get(c.id)) === k).length)
  if (count('new') === cards.length && value === 'all') return null
  const options: [Show, string][] = [
    ['all', 'All'],
    ['mine', 'You own'],
    ['other', 'Other pressing owned'],
    ['new', 'Not owned'],
  ]
  return (
    <div className="mb-3 flex flex-wrap gap-2">
      {options.map(([k, label]) => {
        const n = count(k)
        if (!n && k !== value) return null
        const on = k === value
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(k)}
            className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
              on
                ? 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg'
                : 'bg-stone-200 text-stone-800 hover:bg-stone-300 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700'
            }`}
          >
            {label} <span className={on ? 'opacity-70' : 'text-stone-500'}>{n}</span>
          </button>
        )
      })}
    </div>
  )
}
