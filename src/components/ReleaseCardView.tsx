import type { ReleaseCard } from '../lib/format'
import type { Ownership } from '../lib/ownership'
import { Cover as RecordCover } from './Cover'
import { useHouseholdNote } from './HouseholdCopies'

export function Cover({ src, size = 'size-20' }: { src?: string; size?: string }) {
  return <RecordCover item={{ thumb: src }} small className={`${size} shrink-0 rounded-lg`} />
}

function Badges({ card, own }: { card: ReleaseCard; own?: Ownership }) {
  const atHome = useHouseholdNote()(card.id, card.masterId)
  if (!own) return null
  const badges: [string, string][] = []
  if (own.exactCopies) badges.push(['You own this', 'bg-accent-100 text-accent-700 dark:bg-accent/20 dark:text-accent'])
  else if (own.otherPressings)
    badges.push(['You own another pressing', 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300'])
  if (atHome) badges.push([atHome, 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300'])
  if (own.inWantlist) badges.push(['On your wantlist', 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'])
  if (!badges.length) return null
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {badges.map(([text, cls]) => (
        <span key={text} className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>
          {text}
        </span>
      ))}
    </div>
  )
}

function ReleaseSummary({ card }: { card: ReleaseCard }) {
  const line = [card.label, card.catno].filter(Boolean).join(' · ')
  const where = [card.country, card.year].filter(Boolean).join(' · ')
  return (
    <div className="min-w-0 text-left">
      <p className="truncate font-semibold">{card.title}</p>
      <p className="truncate text-sm text-stone-600 dark:text-stone-400">{card.artist}</p>
      {line && <p className="truncate text-sm text-stone-500">{line}</p>}
      {where && <p className="text-sm text-stone-500">{where}</p>}
      {card.format && <p className="line-clamp-2 text-xs text-stone-500">{card.format}</p>}
    </div>
  )
}

// Discogs API terms ask for this next to any data from them: once per list or page is enough
export function DiscogsCredit({ url = 'https://www.discogs.com' }: { url?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener" className="text-xs text-stone-500 underline underline-offset-2">
      Data provided by Discogs.
    </a>
  )
}

export function ReleaseCardView({
  card,
  own,
  onPick,
  extra,
}: {
  card: ReleaseCard
  own?: Ownership
  onPick: () => void
  extra?: React.ReactNode
}) {
  return (
    <li className="min-w-0 rounded-2xl bg-white shadow-sm ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-800">
      <button type="button" onClick={onPick} className="flex w-full gap-3 p-3 text-left active:bg-stone-50 dark:active:bg-stone-800/50">
        <Cover src={card.thumb} />
        <div className="min-w-0 flex-1">
          <ReleaseSummary card={card} />
          <Badges card={card} own={own} />
          {extra}
        </div>
      </button>
    </li>
  )
}
