import { Dices, Download, Heart, LayoutGrid, List as ListIcon, Printer, SquareCheckBig, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useContext, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { useAddTheirs } from '../components/AddTheirs'
import { FilterSheet } from '../components/FilterSheet'
import { Menu } from '../components/Menu'
import { PageShown } from '../components/PageArea'
import { SelectActions } from '../components/SelectActions'
import { SortPill } from '../components/SortPill'
import { NoRecords } from '../components/NoRecords'
import { ExternalLink, Button, buttonClass, Empty, IconButton, List, Notice, Screen, SearchField, Spinner } from '../components/ui'
import { db, type LibraryItem } from '../db/db'
import { useCollectionMeta } from '../hooks/useCollectionMeta'
import { isCurrent, useFoundInside, useLibrary } from '../hooks/library'
import { useSignedIn } from '../hooks/session'
import { useSync } from '../hooks/sync'
import { useFieldMatches } from '../hooks/useFields'
import { useLogPlay } from '../hooks/plays'
import { useExportCollection } from '../hooks/exportCollection'
import {
  activeFilterCount,
  facets as buildFacets,
  oneOfEach,
  filterItems,
  parseQuery,
  saveSort,
  saveWhose,
  serializeQuery,
  shelves,
  SORTS,
  sortItems,
  type Filters,
  type LibraryQuery,
  type SortKey,
} from '../lib/library'
import { fieldId } from '../lib/fields'
import { onStartOver, rememberTitle, toTop } from '../lib/nav'
import { discogsCollection, discogsPage, plural } from '../lib/format'
import { parseLoan } from '../lib/loans'
import { formatMoney } from '../lib/value'
import { FieldNudge } from './FieldNudge'
import { readChoice, writePref } from '../lib/prefs'
import { PriceCoverage } from '../components/PriceCoverage'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { coverGrid, GridTile, ListRow, LoadMore } from './collection/RecordTiles'
import { ActiveFilters } from './collection/ActiveFilters'
import { BulkBar } from './collection/BulkBar'
import { PlayPicker } from './collection/PlayPicker'
import { useBulk } from './collection/useBulk'
import { useSorting } from './collection/useSorting'
import { useWhose } from './collection/useWhose'
import { WhosePill } from './collection/WhosePill'

type View = 'grid' | 'list'
const VIEW_KEY = 'platter.libraryView'
const PAGE = 120 // items rendered at a time; more load as you scroll

const loadView = () => readChoice<View>(VIEW_KEY, ['grid', 'list'], 'grid')

export function Collection() {
  const { username } = useSignedIn()
  const sync = useSync()
  const search = useSearch()
  const [, navigate] = useLocation()
  // the saved sort and whose records show aren't in the URL, so picking one needs its own nudge to re-read the query
  const [picked, setPicked] = useState(0)
  // picked isn't read inside; it's listed so parseQuery runs again after a saved choice changes
  const query = useMemo(() => parseQuery(search), [search, picked])
  const [text, setText] = useState(query.q)
  // a link can ask for the list, as Stats does for what was paid; otherwise the last one picked
  const [view, setView] = useState<View>(() => (new URLSearchParams(location.search).get('view') === 'list' ? 'list' : loadView()))
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [selected, setSelected] = useState<Set<number> | null>(null) // null = not selecting
  const meta = useCollectionMeta()

  const library = useLibrary()
  const { me, others, together, whose, items, total, counts, ownerOf } = useWhose(library, query)

  // a different list of records, so from its start
  const setQuery = (next: LibraryQuery) => {
    const qs = serializeQuery(next)
    navigate(qs ? `/?${qs}` : '/', { replace: true })
    toTop()
  }
  const setFilters = (filters: Filters) => setQuery({ ...query, filters })
  function showAll() {
    setText('')
    setQuery({ ...query, q: '', exact: undefined, filters: { fields: {} } })
  }

  // typing updates the URL after a short pause
  useEffect(() => {
    if (text === query.q) return
    const t = setTimeout(() => setQuery({ ...query, q: text, exact: undefined }), 200)
    return () => clearTimeout(t)
  })

  // follow the URL when it changes from elsewhere (back button, genre links)
  useEffect(() => setText(query.q), [query.q])
  useEffect(() => setLimit(PAGE), [search])

  const folders = meta.data?.folders ?? []
  const fields = meta.data?.fields ?? []
  const matches = useFieldMatches()
  const lentField = fieldId(matches, 'lentTo')
  const lentTo = (i: LibraryItem) => (lentField === undefined ? undefined : parseLoan(i.fields[lentField])?.to)
  const { ctx, currency, prices, hasPaid, noteOf, nowOf, totalOf } = useSorting(query.sort, matches)

  // records a song or credit on them matched, after the ones matched by their own title, artist, and so on
  const { found, unread } = useFoundInside(items, query)
  const { filtered, copies } = useMemo(() => {
    const { shown, copies } = oneOfEach(filterItems(items ?? [], query, found))
    const all = sortItems(shown, query.sort, ctx, query.reversed)
    const filtered = found.size ? [...all.filter((i) => !found.has(i.instanceId)), ...all.filter((i) => found.has(i.instanceId))] : all
    return { filtered, copies }
  }, [items, query, ctx, found])
  // everyone's copies of these records, for a file
  const everyCopy = (list: LibraryItem[]) => list.flatMap((i) => [i, ...(copies.get(i.instanceId) ?? [])])
  function sortBy(sort: SortKey, reversed: boolean) {
    saveSort(sort, reversed)
    setPicked((n) => n + 1)
    setQuery({ ...query, sort, reversed })
  }
  function showWhose(next?: string) {
    saveWhose(next)
    setPicked((n) => n + 1)
    const { folder, ...rest } = query.filters
    setQuery({ ...query, whose: next, filters: next === me ? query.filters : { ...rest, folder: undefined } })
  }
  // only your own can be changed or priced
  const own = useMemo(() => (together ? filtered.filter((i) => !i.owner) : filtered), [filtered, together])
  const groups = useMemo(() => shelves(filtered, found, limit, query.sort, ctx), [filtered, found, limit, query.sort, ctx])
  const facets = useMemo(
    () =>
      items
        ? buildFacets(
            items,
            query,
            whose && whose !== me ? [] : folders,
            fields,
            currency ? (n) => formatMoney(n, currency, { whole: true }) : undefined,
            found,
          )
        : null,
    [items, query, folders, fields, currency, whose, me, found],
  )

  const fresh = isCurrent(library?.syncedAt)
  const nFilters = activeFilterCount(query.filters)
  const searching = Boolean(query.q) || nFilters > 0
  const onlyCrate = !query.q && nFilters === 1 && query.filters.folder !== undefined
  const crateName = onlyCrate ? facets?.folder.find((o) => o.value === String(query.filters.folder))?.label : undefined

  function toggleView() {
    const next = view === 'grid' ? 'list' : 'grid'
    setView(next)
    writePref(VIEW_KEY, next)
  }

  const [picking, setPicking] = useState(false)
  const { log } = useLogPlay()
  const [playingId, setPlayingId] = useState<number | null>(null)
  async function quickPlay(i: LibraryItem) {
    setPlayingId(i.instanceId)
    await log(i)
    setPlayingId(null)
  }
  // kept behind a page opened from it, it comes back as it was, but with nothing open or half picked
  const shown = useContext(PageShown)
  useEffect(() => {
    if (shown) return
    setSelected(null)
    setFiltersOpen(false)
    setPicking(false)
  }, [shown])
  // tapping the tab again at the top. Listed afresh each time, for the latest query.
  useEffect(() => (shown ? onStartOver(showAll) : undefined))
  // Up next from the app icon's own menu, once there are records to pick from
  const askedToPick = new URLSearchParams(search).has('upnext')
  useEffect(() => {
    if (!askedToPick || !filtered.length) return
    setPicking(true)
    navigate('/', { replace: true })
  }, [askedToPick, filtered.length])
  const shuffle = () => filtered.length && setPicking(true)
  // what the picker is choosing from, when it's not the whole collection
  const pickScope = onlyCrate
    ? crateName
    : searching
      ? plural(filtered.length, 'record')
      : whose && (whose === me ? 'your own records' : `${whose}’s records`)

  const exportCsv = useExportCollection()

  const toolbar = (
    <div className="space-y-2">
      <SearchField label="Search your collection" placeholder="Search artist, title, song, credit…" value={text} onChange={setText} />
      <div className="flex items-center gap-2">
        {/* Paid needs a purchase price field to read from */}
        <SortPill sorts={SORTS.filter((s) => s.key !== 'paid' || hasPaid)} sort={query.sort} reversed={query.reversed} onChange={sortBy} />
        <button
          type="button"
          onClick={() => setFiltersOpen(true)}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap ${
            nFilters ? 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg' : 'bg-stone-200 dark:bg-stone-800'
          }`}
        >
          <SlidersHorizontal size={16} aria-hidden />
          Filters{nFilters ? ` · ${nFilters}` : ''}
        </button>
        {together && <WhosePill me={me} others={others} whose={whose} counts={counts} onChange={showWhose} />}
        {items && (
          <span className="ml-auto text-sm text-stone-500 tabular-nums">{searching ? `${filtered.length} of ${total}` : total}</span>
        )}
      </div>
      {/* in the header, so what's filtered stays in view while scrolling */}
      <ActiveFilters
        filters={query.filters}
        facets={facets}
        onChange={setFilters}
        // a crate is always yours, so there's nobody else's to go back to with one picked
        whose={whose && query.filters.folder === undefined ? { label: whose === me ? 'Mine' : whose, clear: () => showWhose() } : undefined}
      />
    </div>
  )

  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // only what's still in the collection, so the count drops as records are removed
  const chosen = selected ? filtered.filter((i) => selected.has(i.instanceId)) : []
  const chosenCount = chosen.length
  // a housemate's can be exported or added to yours, and the rest is only done to your own
  const mine = chosen.filter((i) => !i.owner)
  const adding = useAddTheirs(() => {
    // for Batch's Back button, rather than how many were selected
    rememberTitle('Collection')
    setSelected(null)
  })
  async function addTheirs() {
    const rows = await db.housemates.bulkGet(chosen.filter((i) => i.owner).map((i): [string, number] => [i.owner!, i.instanceId]))
    await adding.add(rows.flatMap((r) => (r ? [{ ...r, id: r.releaseId, from: r.owner }] : [])))
  }

  const bulk = useBulk(mine, () => setSelected(null))

  const exporting = everyCopy(filtered)
  const exportLabel = searching || own.length < exporting.length ? `Export these ${exporting.length}` : 'Export collection'

  // everything less frequent goes in the More menu; refresh has its own button on desktop
  const more = [
    { label: exportLabel, icon: <Download size={18} />, onSelect: () => exportCsv(exporting), disabled: !filtered.length },
    { label: 'Print collection', icon: <Printer size={18} />, onSelect: () => navigate('/report') },
  ]
  const refresh = {
    label: sync.running ? 'Refreshing…' : 'Refresh from Discogs',
    icon: <RefreshCw size={18} />,
    onSelect: () => sync.refresh(),
    disabled: sync.running,
  }

  const allOn = chosenCount === filtered.length
  const actions = selected ? (
    <SelectActions
      allOn={allOn}
      onAll={() => setSelected(new Set(allOn ? [] : filtered.map((i) => i.instanceId)))}
      onDone={() => setSelected(null)}
    />
  ) : (
    <>
      <IconButton label="Pick a random record" onClick={shuffle} disabled={!filtered.length}>
        <Dices size={20} />
      </IconButton>
      <IconButton label={view === 'grid' ? 'Show as list' : 'Show as grid'} onClick={toggleView}>
        {view === 'grid' ? <ListIcon size={20} /> : <LayoutGrid size={20} />}
      </IconButton>
      <IconButton label="Wantlist" onClick={() => navigate('/wantlist')}>
        <Heart size={20} />
      </IconButton>
      <IconButton label="Select records" onClick={() => setSelected(new Set())} disabled={!filtered.length}>
        <SquareCheckBig size={20} />
      </IconButton>
      <IconButton label="Refresh from Discogs" onClick={() => sync.refresh()} disabled={sync.running} className="hidden lg:block">
        <RefreshCw size={20} className={sync.running ? 'animate-spin' : ''} />
      </IconButton>
      <div className="lg:hidden">
        <Menu label="More" items={[refresh, ...more]} />
      </div>
      <div className="hidden lg:block">
        <Menu label="More" items={more} />
      </div>
    </>
  )

  const tileOf = (i: LibraryItem) => ({
    item: i,
    note: noteOf(i),
    noteDetail: nowOf(i),
    found: found.get(i.instanceId),
    lentTo: lentTo(i),
    owner: ownerOf(i),
    onPlay: () => quickPlay(i),
    playing: playingId === i.instanceId,
    selected: selected?.has(i.instanceId),
    onSelect: selected ? () => toggle(i.instanceId) : undefined,
  })

  // what's typed, looked for on all of Discogs, or the page of whoever a record linked to
  const theirPage = query.exact && discogsPage(query.exact)
  const onDiscogs = `/results?q=${encodeURIComponent(query.q)}`
  const readSoFar = `Songs and credits are still loading for ${plural(unread, 'record')}.`

  let body
  if (!items) {
    body = <Spinner />
  } else if (!fresh) {
    body = <NotCurrent />
  } else if (!items.length && whose && whose !== me) {
    body = <Empty title={`Nothing from ${whose} yet`} />
  } else if (!items.length) {
    body = <NoRecords />
  } else if (!filtered.length) {
    body = (
      <Empty
        title={onlyCrate ? `Nothing in ${crateName ?? 'this crate'}` : 'No matches'}
        text={onlyCrate ? undefined : unread ? readSoFar : 'Try a different search or clear the filters.'}
        actions={
          <>
            <Button variant="secondary" onClick={showAll}>
              Clear search and filters
            </Button>
            {query.q && (
              <Link href={onDiscogs} className={buttonClass('secondary')}>
                Search Discogs
              </Link>
            )}
          </>
        }
      />
    )
  } else {
    body = (
      <>
        <FieldNudge className="mb-4" />
        {currency && prices && <PriceCoverage items={own} prices={prices} currency={currency} />}
        {groups.map((g) => (
          <section key={g.key} className="mb-6">
            {g.label && (
              <h2 className="mb-2 flex items-baseline justify-between gap-3 text-sm font-semibold text-stone-500">
                <span>{g.label}</span>
                {totalOf(g.items) && <span className="font-normal tabular-nums">{totalOf(g.items)}</span>}
              </h2>
            )}
            {view === 'grid' ? (
              <ul className={coverGrid}>
                {g.items.map((i) => (
                  <GridTile key={i.instanceId} {...tileOf(i)} />
                ))}
              </ul>
            ) : (
              <List>
                {g.items.map((i) => (
                  <ListRow key={i.instanceId} {...tileOf(i)} />
                ))}
              </List>
            )}
          </section>
        ))}
        {filtered.length > limit && <LoadMore onVisible={() => setLimit((n) => n + PAGE)} />}
        {query.q && (
          <p className="mt-2 text-sm text-stone-500">
            {unread > 0 && <span className="mb-1 block">{readSoFar}</span>}
            {theirPage ? (
              <ExternalLink href={theirPage} className="font-medium">{`${query.q} on Discogs`}</ExternalLink>
            ) : (
              <Link href={onDiscogs} className="font-medium underline underline-offset-2">
                Search Discogs for “{query.q}”
              </Link>
            )}
          </p>
        )}
        <footer className="mt-4 text-sm">
          <DiscogsCredit url={discogsCollection(username)} />
        </footer>
      </>
    )
  }

  return (
    <Screen
      title={selected ? (chosenCount ? `${chosenCount} selected` : 'Select records') : 'Collection'}
      width="full"
      actions={actions}
      // its space is kept while records load, so they don't jump down when it shows
      toolbar={(!items || ((items.length > 0 || together) && fresh)) && <div className={items ? '' : 'invisible'}>{toolbar}</div>}
    >
      {body}
      {selected && chosenCount > 0 && (
        <BulkBar
          count={mine.length}
          folders={folders}
          onRun={bulk.run}
          onEdit={bulk.editFields}
          onExport={() => exportCsv(everyCopy(chosen))}
          onAdd={mine.length < chosenCount ? addTheirs : undefined}
          fields={fields}
          matches={matches}
          currency={currency ?? 'USD'}
        />
      )}
      {adding.sheet}
      {picking && <PlayPicker items={filtered} scope={pickScope} onClose={() => setPicking(false)} />}
      {filtersOpen && facets && (
        <FilterSheet
          facets={facets}
          filters={query.filters}
          count={filtered.length}
          onChange={setFilters}
          onClose={() => setFiltersOpen(false)}
        />
      )}
    </Screen>
  )
}

// In place of records synced too long ago, since Discogs asks apps not to show data over 6 hours old
function NotCurrent() {
  const { session } = useSignedIn()
  const sync = useSync()
  if (session.expired) {
    return (
      <div className="py-6">
        <Notice tone="info">Log in again to see your collection.</Notice>
      </div>
    )
  }
  if (sync.running) {
    return <Spinner label={sync.total > 1 ? `Syncing your collection (${sync.done} of ${sync.total})` : 'Syncing your collection'} />
  }
  return (
    <div className="space-y-3 py-6">
      <Notice tone={sync.error ? 'error' : 'info'}>
        {sync.error ? `Couldn’t update your collection: ${sync.error}` : 'Your collection is out of date.'}
      </Notice>
      <Button onClick={() => sync.refresh()}>Refresh now</Button>
    </div>
  )
}
