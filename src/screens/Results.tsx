import { SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import type { SearchResult } from '../api/discogs/types'
import { ResultFilterSheet } from '../components/ResultFilterSheet'
import { RunoutButton, RunoutMatch, RunoutPanel } from '../components/RunoutPanel'
import { DiscogsCredit, ReleaseCardView } from '../components/ReleaseCardView'
import { Button, Notice, Screen, Spinner, useBack } from '../components/ui'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { useSignedIn } from '../hooks/session'
import { useSignOut } from '../hooks/signOut'
import { formatBarcodeInput } from '../lib/barcode'
import { toCard, type ReleaseCard } from '../lib/format'
import type { Ranked } from '../lib/runout'
import { computeOwnership } from '../lib/ownership'
import { rememberSearch } from '../lib/recent'
import { DETAILS, kindOf as searchKind, searchesFor } from '../lib/search'
import { activeResultFilters, resultFacets } from '../lib/results'
import { MbNotice, NothingFound } from './results/Notices'
import { kindOf, ShowFilter } from './results/ShowFilter'
import { useResults } from './results/useResults'

// "Artist – Title", as Discogs writes it. Spelled the way Discogs has it when a result matches what
// was typed, so "jane remover" shows as "Jane Remover".
function describeQuery(p: URLSearchParams, cards: ReleaseCard[] = []): string {
  if (p.get('barcode')) return p.get('barcode')!
  if (p.get('catno')) return p.get('catno')!
  const loose = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const artist = p.get('artist') ?? ''
  const title = p.get('title') ?? ''
  const match = cards.find((c) => (!artist || loose(c.artist) === loose(artist)) && (!title || loose(c.title) === loose(title)))
  const record = [artist && (match?.artist ?? artist), title && (match?.title ?? title)].filter(Boolean).join(' – ')
  return [p.get('q'), record, ...DETAILS.map((k) => p.get(k))].filter(Boolean).join(' · ')
}

// Formats with something etched or pressed by the label to match a runout against
const RUNOUT_FORMATS = new Set(['Vinyl', 'Shellac', 'Lathe Cut', 'Acetate', 'Flexi-disc', 'CD', 'CDr', 'SACD', 'DVD', 'DVDr', 'Blu-ray'])
const hasRunout = (c: ReleaseCard) => (c.raw.formats?.map((f) => f.name) ?? c.raw.format ?? []).some((n) => RUNOUT_FORMATS.has(n))

export function Results() {
  const demo = useSignedIn().session.kind === 'demo'
  const leave = useSignOut()
  const qs = useSearch()
  const { params, searched, loaded, results, show, setShow, filters, setFilters, hasMore, loadMore, loadingMore } = useResults(qs)
  const { data } = searched
  const [, navigate] = useLocation()
  // back to wherever the search came from (Search or Scan)
  const back = useBack('/search')
  const [ranked, setRanked] = useState<Ranked<SearchResult>[] | null>(null)
  const [runoutOpen, setRunoutOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    const p = new URLSearchParams(qs)
    const kind = searchKind(p)
    const label = describeQuery(p)
    // without the scan flag: opened again from Recent searches, it's a search like any other
    p.delete('scan')
    if (label) rememberSearch({ kind, label, url: `/results?${p}` })
  }, [qs])

  // a search that only matched a runout is matched by it straight away, so the right pressing shows
  const typedRunout = data?.kind === 'search' && data.runout ? params.get('catno')! : ''
  useEffect(() => {
    if (typedRunout) setRunoutOpen(true)
  }, [typedRunout])

  const nFilters = activeResultFilters(filters)
  const facets = useMemo(() => resultFacets(loaded, filters), [loaded, filters])
  const cards = useMemo(() => results.map(toCard), [results])
  const matchOf = useMemo(() => new Map(ranked?.map((r) => [r.item.id, r.result])), [ranked])
  // in runout order once something has been typed (right after a filter changes, the order can still
  // have ones it took out). Digital releases are rarely the one in your hands, so they go last
  const ordered = (ranked ? ranked.flatMap((r) => cards.find((c) => c.id === r.item.id) ?? []) : [...cards]).sort(
    (a, b) => Number(isDigital(a)) - Number(isDigital(b)),
  )

  // badges come from the local index, so they update live after an add
  const own = useKept(
    `resultsOwned ${qs}`,
    async () => {
      if (!loaded.length) return new Map()
      const [owned, wants] = await Promise.all([db.collection.toArray(), db.wants.toArray()])
      return new Map(loaded.map(toCard).map((c) => [c.id, computeOwnership(c.id, c.masterId, owned, wants)]))
    },
    [loaded],
  )

  return (
    <Screen
      title={params.get('barcode') ? formatBarcodeInput(params.get('barcode')!) : describeQuery(params, cards) || 'Results'}
      back={back}
      width="wide"
    >
      {searched.loading && !data && <Spinner label="Searching Discogs" />}
      {searched.error && <Notice tone="error">{searched.error.message}</Notice>}

      {data?.kind === 'musicbrainz' && <MbNotice mb={data.mb} />}

      {/* the demo only has its own few records */}
      {demo && (data?.kind === 'none' || (data?.kind === 'search' && !loaded.length)) ? (
        <Notice tone="info">
          The demo searches a small sample catalog.{' '}
          <button type="button" onClick={() => leave()} className="font-semibold underline underline-offset-2">
            Log in
          </button>{' '}
          to search all of Discogs.
        </Notice>
      ) : (
        <>
          {data?.kind === 'none' && <NothingFound barcode={data.barcode} mb={data.mb} />}
          {loaded.length > 0 && !cards.length ? (
            <Notice tone="info">No results match your filters.</Notice>
          ) : (
            data?.kind === 'search' && !cards.length && <Notice tone="info">No results. Try fewer words or check the spelling.</Notice>
          )}
        </>
      )}

      {loaded.length > 0 && (
        <>
          <p className="mb-3 text-sm text-stone-500">
            {nFilters ? `${cards.length} of ${loaded.length} results` : resultsLine(loaded.length, Boolean(params.get('barcode')))}
          </p>
          <div className="flex flex-wrap gap-2">
            {loaded.length >= 4 && (
              <button
                type="button"
                onClick={() => setFiltersOpen(true)}
                className={`mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${
                  nFilters
                    ? 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg'
                    : 'bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700'
                }`}
              >
                <SlidersHorizontal size={16} aria-hidden />
                Filters{nFilters ? ` · ${nFilters}` : ''}
              </button>
            )}
            {/* only when there are at least two pressings a runout could tell apart, not cassettes or files */}
            {cards.filter(hasRunout).length > 1 && !runoutOpen && <RunoutButton onClick={() => setRunoutOpen(true)} />}
          </div>
          <RunoutPanel
            key={typedRunout}
            candidates={results}
            onRanked={setRanked}
            open={runoutOpen}
            onOpenChange={setRunoutOpen}
            initial={typedRunout}
          />
          <ShowFilter cards={cards} own={own} value={show} onChange={setShow} />
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ordered
              .filter((c) => show === 'all' || kindOf(own?.get(c.id)) === show)
              .map((c) => (
                <ReleaseCardView
                  key={c.id}
                  card={c}
                  own={own?.get(c.id)}
                  onPick={() => navigate(`/release/${c.id}${params.has('scan') ? '?scan=1' : ''}`)}
                  extra={matchOf.get(c.id) && <RunoutMatch result={matchOf.get(c.id)!} />}
                />
              ))}
          </ul>
          {hasMore && (
            <Button variant="secondary" className="mt-4 w-full" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Loading…' : 'Show more results'}
            </Button>
          )}
          <p className="mt-4">
            <DiscogsCredit url={discogsSearch(params)} />
          </p>
        </>
      )}
      {filtersOpen && (
        <ResultFilterSheet
          facets={facets}
          filters={filters}
          count={cards.length}
          onChange={setFilters}
          onClose={() => setFiltersOpen(false)}
        />
      )}
    </Screen>
  )
}

// The same search on discogs.com
function discogsSearch(params: URLSearchParams): string {
  const barcode = params.get('barcode')
  const asked = Object.entries(barcode ? { q: barcode } : searchesFor(params)[0]).filter(([, v]) => v !== undefined)
  return `https://www.discogs.com/search/?${new URLSearchParams([...asked.map(([k, v]) => [k, String(v)]), ['type', 'release']])}`
}

function resultsLine(n: number, barcode: boolean): string {
  if (n === 1) return barcode ? 'One pressing has this barcode' : '1 result'
  return barcode ? `${n} pressings share this barcode` : `${n} results`
}

const isDigital = (c: ReleaseCard) => {
  const names = c.raw.formats?.map((f) => f.name) ?? c.raw.format ?? []
  return names.length > 0 && names[0] === 'File' && !names.some((n) => n === 'Vinyl' || n === 'CD' || n === 'Cassette')
}
