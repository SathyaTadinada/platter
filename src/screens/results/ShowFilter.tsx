import { FilterChip } from '../../components/ui'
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
        return <FilterChip key={k} label={label} count={n} on={k === value} onClick={() => onChange(k)} />
      })}
    </div>
  )
}
