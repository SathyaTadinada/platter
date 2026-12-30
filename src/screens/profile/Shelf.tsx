import type { ReactNode } from 'react'
import { SearchField, Button, Empty } from '../../components/ui'
import { SortPill } from '../../components/SortPill'
import { SHELF_SORTS } from '../../lib/profile'
import { CoverTile, coverGrid } from '../collection/RecordTiles'
import type { Published } from './usePublished'

// search and sort only show once a list is longer than a screen or so
const SHORT_LIST = 24

type ShelfRecord = Published['records'][number]

// The records in someone's collection or wantlist
export function Shelf({
  published,
  searchLabel,
  hrefOf,
  picked,
  onPick,
  extras,
}: {
  published: Published
  searchLabel: string
  hrefOf: (record: ShelfRecord) => string
  picked: Set<string> | null // null when not picking any
  onPick: (key: string) => void
  extras?: (record: ShelfRecord) => { mark?: ReactNode; under?: ReactNode } // over a record's cover, and under its title
}) {
  const { rows, records, more, load, loading, loadingRest, order, setOrder, searching } = published
  const total = rows?.length ?? 0
  const setText = (text: string) => setOrder({ ...order, text })

  return (
    <>
      {(total > SHORT_LIST || more) && (
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <SearchField
            className="sm:w-80"
            label={searchLabel}
            placeholder="Search artist, title, label…"
            value={order.text}
            onChange={setText}
          />
          <div className="flex items-center gap-2">
            <SortPill
              sorts={SHELF_SORTS}
              sort={order.sort}
              reversed={order.reversed}
              onChange={(sort, reversed) => setOrder({ ...order, sort, reversed })}
            />
            <span className="ml-auto text-sm text-stone-500 tabular-nums sm:ml-2">
              {loadingRest ? (
                <span
                  role="status"
                  aria-label="Loading"
                  className="block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                />
              ) : (
                !more && (searching ? `${records.length} of ${total}` : total)
              )}
            </span>
          </div>
        </div>
      )}
      {!records.length && !loadingRest && (
        <Empty
          title="No matches"
          actions={
            <Button variant="secondary" onClick={() => setText('')}>
              Clear search
            </Button>
          }
        />
      )}
      <ul className={coverGrid}>
        {records.map((r) => {
          const { mark, under } = extras?.(r) ?? {}
          return (
            <li key={r.key} className="min-w-0">
              <CoverTile
                item={r.item}
                href={hrefOf(r)}
                mark={mark}
                selected={picked?.has(r.key)}
                onSelect={picked ? () => onPick(r.key) : undefined}
              />
              {under}
            </li>
          )
        })}
      </ul>
      {more && !loadingRest && (
        <Button variant="secondary" className="mt-4 w-full" disabled={loading} onClick={() => load(more)}>
          {loading ? 'Loading…' : 'Show more'}
        </Button>
      )}
    </>
  )
}
