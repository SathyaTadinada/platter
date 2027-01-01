import { ChevronRight, CircleAlert, CircleCheck, Disc3, Loader, Pencil, RotateCw, X } from 'lucide-react'
import type { QueueItem } from '../../db/db'
import { formatBarcodeInput } from '../../lib/barcode'
import { addingElsewhere, STUCK_AFTER } from '../../lib/queue'
import { shortGrade, toCard } from '../../lib/format'
import { formatPrice, hasMetadata, type Metadata } from '../../lib/metadata'
import { tagShape } from '../../components/ui'

function Badge({ tone, children }: { tone: 'warn' | 'good' | 'plain'; children: React.ReactNode }) {
  const cls = {
    warn: 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200',
    good: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200',
    plain: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
  }[tone]
  return <span className={`max-w-full truncate ${tagShape} ${cls}`}>{children}</span>
}

type RowProps = {
  item: QueueItem
  dupe?: boolean
  online?: boolean
  ownedExact?: boolean
  ownedOther?: boolean
  wanted?: boolean
  atHome?: string // which housemates have it
  onResolve?: () => void
  onRemove?: () => void
  onRetry?: () => void
  onEdit?: () => void
  onTakeOver?: () => void
  currency?: string
  cover?: string // for rows that came without one
  fills?: string[] // what it adds and changes (details from an import, or from someone's copy), a line each
}

const Working = ({ children }: { children: string }) => (
  <span className="inline-flex items-center gap-1">
    <Loader size={14} className="animate-spin" aria-hidden /> {children}
  </span>
)

// Where it is on the way into the collection. Nothing for one that's ready.
function Status({ item, online, onTakeOver }: Pick<RowProps, 'item' | 'online' | 'onTakeOver'>) {
  const elsewhere = `Not on Discogs by barcode. MusicBrainz lists it as ${item.guess}.`
  switch (item.status) {
    case 'pending':
      return online ? 'Waiting to look up' : 'Will look up when online'
    case 'looking':
      return <Working>Looking up</Working>
    case 'choose':
      return item.via === 'musicbrainz' ? elsewhere : `${item.candidates?.length} pressings share this barcode`
    case 'notfound':
      return item.guess ? elsewhere : 'No match on Discogs'
    case 'failed':
      return <span className="text-red-600 dark:text-red-400">{item.error}</span>
    case 'adding':
      if (!addingElsewhere(item)) return <Working>Adding</Working>
      return (
        <>
          Adding on another device
          {/* that device may have closed partway through */}
          {onTakeOver && Date.now() - (item.addStartedAt ?? 0) > STUCK_AFTER && (
            <>
              {' · '}
              <button type="button" onClick={onTakeOver} className="font-semibold text-stone-700 underline dark:text-stone-300">
                Add here instead
              </button>
            </>
          )}
        </>
      )
    case 'added':
      if (item.warning) return <span className="text-amber-700 dark:text-amber-400">{item.warning}</span>
      return (
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
          <CircleCheck size={14} aria-hidden /> {item.fill ? 'Updated' : 'Added'}
        </span>
      )
  }
}

const iconButton =
  'flex size-11 shrink-0 items-center justify-center rounded-full text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800'

function metaSummary(m: Metadata, currency: string): string {
  const cond = [shortGrade(m.mediaCondition), shortGrade(m.sleeveCondition)].filter(Boolean).join('/')
  return [cond, formatPrice(m.price, currency), m.store, m.location].filter(Boolean).join(' · ')
}

export function Row({
  item,
  dupe,
  online = true,
  ownedExact,
  ownedOther,
  wanted,
  atHome,
  onResolve,
  onRemove,
  onRetry,
  onEdit,
  onTakeOver,
  currency = 'USD',
  cover,
  fills,
}: RowProps) {
  const r = item.release
  const added = item.status === 'added'
  // not picked yet: the releases sharing a barcode are nearly always the same album, so
  // its cover and name help tell which record this is
  const guess = !r && item.candidates?.length ? toCard(item.candidates[0]) : undefined
  const shown = r ?? guess
  const thumb = shown?.thumb ?? cover
  const meta = r ? [r.label, r.catno, r.year].filter(Boolean).join(' · ') : ''

  const body = (
    <>
      {thumb ? (
        <img src={thumb} alt="" loading="lazy" className="size-12 shrink-0 rounded-md bg-stone-200 object-cover dark:bg-stone-800" />
      ) : (
        <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-stone-200 text-stone-400 dark:bg-stone-800">
          {item.status === 'failed' ? <CircleAlert size={20} aria-hidden /> : <Disc3 size={20} aria-hidden />}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{shown?.title ?? (item.barcode && formatBarcodeInput(item.barcode))}</p>
        {shown && <p className="truncate text-sm text-stone-600 dark:text-stone-400">{shown.artist}</p>}
        {meta && <p className="truncate text-xs text-stone-500">{meta}</p>}
        {!added &&
          fills?.map((line) => (
            <p key={line} className="truncate text-xs text-stone-600 dark:text-stone-400" title={line}>
              {line}
            </p>
          ))}
        {item.status !== 'ready' && (
          <p className="text-xs text-stone-500">
            <Status item={item} online={online} onTakeOver={onTakeOver} />
          </p>
        )}
        {item.meta && hasMetadata(item.meta) && !added && (
          <p className="truncate text-xs text-stone-600 dark:text-stone-400">{metaSummary(item.meta, currency)}</p>
        )}
        {(dupe || ownedExact || ownedOther || atHome || wanted || item.source === 'csv') && !added && (
          <div className="mt-1 flex flex-wrap gap-1">
            {ownedExact && !item.fill && <Badge tone="warn">Already in collection</Badge>}
            {ownedOther && <Badge tone="plain">You own another pressing</Badge>}
            {atHome && !item.fill && <Badge tone="plain">{atHome}</Badge>}
            {wanted && <Badge tone="good">On your wantlist</Badge>}
            {dupe && <Badge tone="warn">Scanned twice</Badge>}
            {item.source === 'csv' && <Badge tone="plain">{item.from ? `From ${item.from}` : 'Imported'}</Badge>}
          </div>
        )}
      </div>
    </>
  )

  return (
    <li className="flex items-center pr-1">
      {onResolve ? (
        <button
          type="button"
          onClick={onResolve}
          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50"
        >
          {body}
          <span className="shrink-0 text-sm font-semibold text-stone-700 dark:text-stone-300">
            {item.status === 'ready' ? (
              <>
                {/* phones are short on room in this row; the whole row is tappable anyway */}
                <span className="hidden sm:inline">Change</span>
                <ChevronRight size={18} className="text-stone-400 sm:hidden" aria-label="Change" />
              </>
            ) : (
              'Pick'
            )}
          </span>
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5">{body}</div>
      )}
      {onEdit && (
        <button type="button" aria-label="Details" onClick={onEdit} className={iconButton}>
          <Pencil size={17} />
        </button>
      )}
      {onRetry && item.status === 'failed' && (
        <button type="button" aria-label="Try again" onClick={onRetry} className={iconButton}>
          <RotateCw size={18} />
        </button>
      )}
      {onRemove && (
        <button
          type="button"
          aria-label="Remove from batch"
          title="Remove from batch"
          onClick={onRemove}
          className={`${iconButton} hover:text-red-600 dark:hover:text-red-400`}
        >
          <X size={18} />
        </button>
      )}
    </li>
  )
}
