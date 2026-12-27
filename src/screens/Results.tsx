import { SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { searchReleases } from '../api/discogs/endpoints'
import type { SearchParams, SearchResult } from '../api/discogs/types'
import { coverArtUrl, searchMbBarcode, type MbRelease } from '../api/musicbrainz'
import { ResultFilterSheet } from '../components/ResultFilterSheet'
import { RunoutButton, RunoutMatch, RunoutPanel } from '../components/RunoutPanel'
import { DiscogsCredit, ReleaseCardView } from '../components/ReleaseCardView'
import { toast } from '../components/Toaster'
import { Button, buttonClass, Notice, Screen, Spinner, useBack } from '../components/ui'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { useSignedIn } from '../hooks/session'
import { useSignOut } from '../hooks/signOut'
import { useAsync } from '../hooks/useAsync'
import { formatBarcodeInput } from '../lib/barcode'
import { toCard, type ReleaseCard } from '../lib/format'
import { lookupBarcode, type LookupResult } from '../lib/lookup'
import type { Ranked } from '../lib/runout'
import { computeOwnership, type Ownership } from '../lib/ownership'
import { rememberPage, savedPage } from '../lib/nav'
import { rememberSearch } from '../lib/recent'
import { asResult, DETAILS, kindOf as searchKind, ownMatches, searchesFor, searchesOwn } from '../lib/search'
import { activeResultFilters, filterResults, resultFacets, type ResultFilters } from '../lib/results'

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
  const { client, session } = useSignedIn()
  const demo = session.kind === 'demo'
  const leave = useSignOut()
  const qs = useSearch()
  const params = new URLSearchParams(qs)
  const [, navigate] = useLocation()
  // back to wherever the search came from (Search or Scan)
  const back = useBack('/search')
  // coming back to these results (from a release, say) brings back the filters and extra pages
  const [saved] = useState(() => savedPage<Kept>())
  const [show, setShow] = useState<Show>(saved?.show ?? 'all')
  const [ranked, setRanked] = useState<Ranked<SearchResult>[] | null>(null)
  const [runoutOpen, setRunoutOpen] = useState(false)
  const [filters, setFilters] = useState<ResultFilters>(saved?.filters ?? {})
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [more, setMore] = useState<More>(saved ? { ...saved.more, loading: false } : { page: 1, results: [], loading: false })
  useEffect(() => rememberPage({ show, filters, more } satisfies Kept), [show, filters, more])

  // a new search starts from scratch
  const lastQs = useRef(qs)
  useEffect(() => {
    if (lastQs.current === qs) return
    lastQs.current = qs
    setFilters({})
    setShow('all')
    setMore({ page: 1, results: [], loading: false })
  }, [qs])

  useEffect(() => {
    const p = new URLSearchParams(qs)
    const kind = searchKind(p)
    const label = describeQuery(p)
    // without the scan flag: opened again from Recent searches, it's a search like any other
    p.delete('scan')
    if (label) rememberSearch({ kind, label, url: `/results?${p}` })
  }, [qs])

  const search = (p: SearchParams) => searchReleases(client, p).then((r) => r.results)
  const catno = params.get('catno')
  const [searchParams, extraParams] = searchesFor(params)

  // One page of the search, with the second one's after it when there is one
  async function searchPage(page: number, pages = [1, 1]) {
    const [r, extra] = await Promise.all([
      page > pages[0] ? null : searchReleases(client, searchParams, page),
      !extraParams || page > pages[1] ? null : searchReleases(client, extraParams, page).catch(() => null),
    ])
    const results = [...(r?.results ?? []), ...(extra?.results ?? [])]
    return { results, pages: page > 1 ? pages : [r?.pagination?.pages ?? 1, extra?.pagination?.pages ?? 1] }
  }

  // Your own records that match go first. Discogs' version takes over once the page it's on is loaded.
  async function ownFirst(results: SearchResult[]) {
    const mine = ownMatches(params, await db.collection.toArray())
    const contents = await db.contents.bulkGet(mine.map((i) => i.releaseId))
    const own = mine.map((i, n) => asResult(i, contents[n]?.credits.find((c) => c.role === 'Country')?.name))
    return byId([...own, ...results])
  }

  // runout: what was typed matched no catalog number, only a runout
  const state = useAsync<LookupResult | { kind: 'search'; results: SearchResult[]; pages: number[]; runout?: boolean }>(
    async () => {
      const barcode = params.get('barcode')
      if (barcode) return lookupBarcode(barcode, { searchDiscogs: search, searchMb: (b) => searchMbBarcode(b) })
      if (catno) {
        // What's etched near the label is easy to take for the catalog number, and often starts with it.
        // Discogs keeps runouts with a release's other identifiers, which its barcode search covers, so
        // the same text goes there too. Pressings whose runout has it come first.
        const [byCatno, byRunout] = await Promise.all([
          searchReleases(client, searchParams),
          searchReleases(client, { barcode: catno }).catch(() => null),
        ])
        const etched = byRunout?.results ?? []
        const results = [...etched, ...byCatno.results]
        return {
          kind: 'search',
          // when only runouts matched, their order is what matters
          results: byCatno.results.length ? await ownFirst(results) : byId(results),
          pages: [byCatno.pagination?.pages ?? 1],
          runout: !byCatno.results.length && etched.length > 0,
        }
      }
      const first = await searchPage(1)
      return { kind: 'search', ...first, results: await ownFirst(first.results) }
    },
    [qs, client],
    `results ${qs}`,
  )
  // a search that only matched a runout is matched by it straight away, so the right pressing shows
  const typedRunout = state.data?.kind === 'search' && state.data.runout ? catno! : ''
  useEffect(() => {
    if (typedRunout) setRunoutOpen(true)
  }, [typedRunout])

  const pages = state.data?.kind === 'search' ? state.data.pages : [1]
  const lastPage = Math.max(...pages)
  async function loadMore() {
    let page = more.page
    setMore((m) => ({ ...m, loading: true }))
    try {
      const owned = show === 'all' ? [] : await db.collection.toArray()
      const had = new Set(loaded.map((r) => r.id))
      const shows = (r: SearchResult) => show === 'all' || kindOf(computeOwnership(r.id, r.master_id, owned, [])) === show
      // with something picked, keep going until there's more of it, for a few pages at most
      for (let more = true, tries = 0; more && tries < 5 && page < lastPage; tries++) {
        const { results } = await searchPage(++page, pages)
        if (lastQs.current !== qs) return // searched for something else meanwhile
        const at = page
        setMore((m) => ({ page: at, results: [...m.results, ...results], loading: true }))
        more = !filterResults(results, filters).some((r) => !had.has(r.id) && shows(r))
      }
      setMore((m) => ({ ...m, loading: false }))
    } catch (e) {
      if (lastQs.current !== qs) return
      setMore((m) => ({ ...m, loading: false }))
      toast((e as Error).message, { tone: 'error' })
    }
  }

  const loaded = useMemo(() => {
    const base = state.data && 'results' in state.data ? state.data.results : []
    return byId([...base, ...more.results])
  }, [state.data, more.results])
  const facets = useMemo(() => resultFacets(loaded, filters), [loaded, filters])
  const results = useMemo(() => filterResults(loaded, filters), [loaded, filters])
  const cards = useMemo(() => results.map(toCard), [results])
  const matchOf = useMemo(() => new Map(ranked?.map((r) => [r.item.id, r.result])), [ranked])
  // in runout order once something has been typed (right after a filter changes, the order can still
  // have ones it took out)
  // digital releases are rarely the one in your hands, so they go last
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
      {state.loading && !state.data && <Spinner label="Searching Discogs" />}
      {state.error && <Notice tone="error">{state.error.message}</Notice>}

      {state.data?.kind === 'musicbrainz' && <MbNotice mb={state.data.mb} />}

      {/* the demo only has its own few records */}
      {demo && (state.data?.kind === 'none' || (state.data?.kind === 'search' && !loaded.length)) ? (
        <Notice tone="info">
          The demo searches a small sample catalog.{' '}
          <button type="button" onClick={() => leave()} className="font-semibold underline underline-offset-2">
            Log in
          </button>{' '}
          to search all of Discogs.
        </Notice>
      ) : (
        <>
          {state.data?.kind === 'none' && <NothingFound barcode={state.data.barcode} mb={state.data.mb} />}
          {loaded.length > 0 && !cards.length ? (
            <Notice tone="info">No results match your filters.</Notice>
          ) : (
            state.data?.kind === 'search' &&
            !cards.length && <Notice tone="info">No results. Try fewer words or check the spelling.</Notice>
          )}
        </>
      )}

      {loaded.length > 0 && (
        <>
          <p className="mb-3 text-sm text-stone-500">
            {activeResultFilters(filters)
              ? `${cards.length} of ${loaded.length} results`
              : resultsLine(loaded.length, Boolean(params.get('barcode')))}
          </p>
          <div className="flex flex-wrap gap-2">
            {loaded.length >= 4 && (
              <button
                type="button"
                onClick={() => setFiltersOpen(true)}
                className={`mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${
                  activeResultFilters(filters)
                    ? 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg'
                    : 'bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700'
                }`}
              >
                <SlidersHorizontal size={16} aria-hidden />
                Filters{activeResultFilters(filters) ? ` · ${activeResultFilters(filters)}` : ''}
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
          {/* your own are all here from the start */}
          {state.data?.kind === 'search' && more.page < lastPage && !(show === 'mine' && searchesOwn(params)) && (
            <Button variant="secondary" className="mt-4 w-full" disabled={more.loading} onClick={loadMore}>
              {more.loading ? 'Loading…' : 'Show more results'}
            </Button>
          )}
          <p className="mt-4">
            <DiscogsCredit
              url={`https://www.discogs.com/search/?${new URLSearchParams({ ...(params.get('barcode') ? { q: params.get('barcode')! } : JSON.parse(JSON.stringify(searchParams))), type: 'release' })}`}
            />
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

function resultsLine(n: number, barcode: boolean): string {
  if (n === 1) return barcode ? 'One pressing has this barcode' : '1 result'
  return barcode ? `${n} pressings share this barcode` : `${n} results`
}

function MbNotice({ mb }: { mb: MbRelease }) {
  return (
    <div className="mb-4 flex gap-3 rounded-2xl bg-stone-100 p-3 dark:bg-stone-900">
      <img
        src={coverArtUrl(mb.mbid)}
        alt=""
        className="size-16 shrink-0 rounded-lg object-cover"
        onError={(e) => (e.currentTarget.hidden = true)}
      />
      <p className="text-sm text-stone-700 dark:text-stone-300">
        This barcode isn’t on Discogs. Showing results for <b>{mb.artist}</b> – <b>{mb.title}</b>
        {mb.date ? ` (${mb.date.slice(0, 4)})` : ''} from MusicBrainz.
      </p>
    </div>
  )
}

function NothingFound({ barcode, mb }: { barcode: string; mb: MbRelease[] }) {
  const guess = mb[0]
  const titleSearch = new URLSearchParams({ mode: 'title', ...(guess ? { artist: guess.artist, title: guess.title } : {}) })
  return (
    <div className="space-y-4">
      <Notice tone="info">
        No match on Discogs for {barcode}.
        {guess ? ` MusicBrainz lists it as ${guess.artist} – ${guess.title}, but that isn’t on Discogs either.` : ''}
      </Notice>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Try the catalog number on the spine or label. Many older records aren’t listed by barcode.
      </p>
      <div className="grid gap-2">
        <Link href="/search?mode=catno" className={buttonClass('primary')}>
          Search by catalog number
        </Link>
        <Link href={`/search?${titleSearch}`} className={buttonClass('secondary')}>
          Search by artist and title
        </Link>
        <Link href="/scan" className={buttonClass('ghost')}>
          Scan again
        </Link>
      </div>
    </div>
  )
}

// each release once, where it first came up, as it last came
const byId = (rs: SearchResult[]) => [...new Map(rs.map((r) => [r.id, r])).values()]

type Show = 'all' | 'mine' | 'other' | 'new'
type More = { page: number; results: SearchResult[]; loading: boolean }
type Kept = { show: Show; filters: ResultFilters; more: More }

const kindOf = (o?: Ownership): Exclude<Show, 'all'> => (o?.exactCopies ? 'mine' : o?.otherPressings ? 'other' : 'new')

// Narrow a long list down by what's already in the collection; only shown when it helps
function ShowFilter({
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

const isDigital = (c: ReleaseCard) => {
  const names = c.raw.formats?.map((f) => f.name) ?? c.raw.format ?? []
  return names.length > 0 && names[0] === 'File' && !names.some((n) => n === 'Vinyl' || n === 'CD' || n === 'Cassette')
}
