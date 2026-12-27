import { Dices, Download, Heart, LayoutGrid, List as ListIcon, Printer, SquareCheckBig, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { useContext, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { deleteInstance, editInstance, setFieldValue } from '../api/discogs/endpoints'
import { useAddTheirs } from '../components/AddTheirs'
import { FilterSheet } from '../components/FilterSheet'
import { Menu } from '../components/Menu'
import { PageShown } from '../components/PageArea'
import { SortPill } from '../components/SortPill'
import { toast } from '../components/Toaster'
import { NoRecords } from '../components/NoRecords'
import { ExternalLink, Button, buttonClass, Empty, IconButton, List, Notice, Screen, SearchField, Spinner } from '../components/ui'
import { db, type LibraryItem } from '../db/db'
import { invalidateCollectionMeta, useCollectionMeta } from '../hooks/useCollectionMeta'
import { isCurrent, useFoundInside, useLibrary } from '../hooks/library'
import { useHousehold } from '../hooks/household'
import { recordsOf, whoHas } from '../lib/household'
import { useSignedIn } from '../hooks/session'
import { useSync } from '../hooks/sync'
import { useFieldMatches } from '../hooks/useFields'
import { useListening, useLogPlay } from '../hooks/plays'
import { dayAgo } from '../lib/time'
import { forgetCopy, sendUnsent, targetOf } from '../lib/unsent'
import { useExportCollection } from '../hooks/exportCollection'
import { usePriceBasis } from '../hooks/priceBasis'
import { useCurrency, useFreshPrices } from '../hooks/prices'
import {
  activeFilterCount,
  facets as buildFacets,
  oneOfEach,
  filterItems,
  groupItems,
  parseQuery,
  saveSort,
  saveWhose,
  serializeQuery,
  SORTS,
  sortItems,
  type Filters,
  type LibraryQuery,
  type SortContext,
  type SortKey,
} from '../lib/library'
import { fieldFor } from '../lib/fields'
import { onStartOver, rememberTitle, toTop } from '../lib/nav'
import { discogsCollection, discogsPage, plural } from '../lib/format'
import { parseLoan } from '../lib/loans'
import { formatMoney, parseMoney, valueOf } from '../lib/value'
import { applyFields, runBulk } from '../lib/bulk'
import { FieldNudge } from './FieldNudge'
import { readChoice, writePref } from '../lib/prefs'
import { PriceCoverage } from '../components/PriceCoverage'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { GridTile, ListRow, LoadMore } from './collection/RecordTiles'
import { ActiveFilters } from './collection/ActiveFilters'
import { BulkBar } from './collection/BulkBar'
import { PlayPicker } from './collection/PlayPicker'
import { WhosePill } from './collection/WhosePill'

type View = 'grid' | 'list'
const VIEW_KEY = 'platter.libraryView'
const PAGE = 120 // items rendered at a time; more load as you scroll

const loadView = () => readChoice<View>(VIEW_KEY, ['grid', 'list'], 'grid')

export function Collection() {
  const { client, username, session } = useSignedIn()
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
  // yours, and your housemates' beside them. A crate is one of yours, so with one picked only yours count.
  const { others, items: theirItems, owners } = useHousehold()
  const together = others.length > 0
  const me = username.toLowerCase()
  const asked = query.filters.folder !== undefined ? me : query.whose?.toLowerCase()
  const whose = together && (asked === me || others.some((m) => m.username === asked)) ? asked : undefined
  const items = useMemo(() => library && recordsOf(library.items, theirItems, whose, me), [library, theirItems, whose, me])

  const total = useMemo(() => oneOfEach(items ?? []).shown.length, [items])
  const yours = useMemo(() => new Set(library?.items.map((i) => i.releaseId)), [library])
  // with everyone's together, whose it is
  const ownerOf = (i: LibraryItem) => (whose || !together ? undefined : whoHas(yours.has(i.releaseId), owners(i.releaseId).same))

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
  // prices only matter when sorting by value, or by what was paid (to set it beside today's)
  const byValue = query.sort === 'value' || query.sort === 'paid'
  const currency = useCurrency()
  const prices = useFreshPrices(byValue ? currency : undefined)
  const matches = useFieldMatches()
  const lentField = matches ? fieldFor(matches, 'lentTo')?.id : undefined
  const lentTo = (i: LibraryItem) => (lentField === undefined ? undefined : parseLoan(i.fields[lentField])?.to)
  const mediaField = matches ? fieldFor(matches, 'mediaCondition')?.id : undefined
  const listened = useListening()
  const locationField = matches ? fieldFor(matches, 'location')?.id : undefined
  const paidField = matches ? fieldFor(matches, 'purchasePrice')?.id : undefined
  const basis = usePriceBasis()
  const sortCtx = useMemo<SortContext>(() => {
    const byInstance = new Map(listened && [...listened.rows, ...listened.theirs].map((r) => [r.item.instanceId, r]))
    return {
      value: prices ? (i) => valueOf(prices.get(i.releaseId), mediaField ? i.fields[mediaField] : undefined, basis)?.amount : undefined,
      money: currency ? (n) => formatMoney(n, currency, { whole: true }) : undefined,
      plays: (i) => byInstance.get(i.instanceId)?.count ?? 0,
      lastPlayed: (i) => byInstance.get(i.instanceId)?.last,
      location: locationField !== undefined ? (i) => i.fields[locationField] : undefined,
      paid: paidField !== undefined ? (i) => parseMoney(i.fields[paidField]) : undefined,
    }
  }, [prices, currency, mediaField, listened, locationField, paidField, basis])

  // a short note under each record for sorts where it helps
  const noteOf = (i: LibraryItem) => {
    if (query.sort === 'paid' || query.sort === 'value') {
      const v = sortCtx[query.sort]?.(i)
      return v === undefined || !currency ? undefined : formatMoney(v, currency)
    }
    if (query.sort === 'plays') {
      const n = sortCtx.plays?.(i) ?? 0
      return n ? plural(n, 'play') : undefined
    }
    if (query.sort === 'played') {
      const t = sortCtx.lastPlayed?.(i)
      return t ? dayAgo(t) : undefined
    }
  }

  // beside what was paid, what it's worth now
  const nowOf = (i: LibraryItem) => {
    if (query.sort !== 'paid' || !currency) return undefined
    const v = sortCtx.value?.(i)
    return v === undefined ? undefined : `now ${formatMoney(v, currency)}`
  }
  // under a price band's heading, what its records came to and how many there are
  const groupTotal = (list: LibraryItem[]) => {
    const pick = query.sort === 'paid' ? sortCtx.paid : query.sort === 'value' ? sortCtx.value : undefined
    if (!pick || !currency) return undefined
    const amounts = list.map(pick).filter((n): n is number => n !== undefined)
    const records = plural(list.length, 'record')
    if (!amounts.length) return records
    const total = amounts.reduce((a, b) => a + b, 0)
    return `${formatMoney(total, currency, { whole: true })} · ${records}`
  }

  // records a song or credit on them matched, after the ones matched by their own title, artist, and so on
  const { found, unread } = useFoundInside(items, query)
  const { filtered, copies } = useMemo(() => {
    const { shown, copies } = oneOfEach(filterItems(items ?? [], query, found))
    const all = sortItems(shown, query.sort, sortCtx, query.reversed)
    const filtered = found.size ? [...all.filter((i) => !found.has(i.instanceId)), ...all.filter((i) => found.has(i.instanceId))] : all
    return { filtered, copies }
  }, [items, query, sortCtx, found])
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
  // headings only help when groups are reasonably full; sparse ones just break up the grid
  const groups = useMemo(() => {
    const first = found.size ? filtered.filter((i) => !found.has(i.instanceId)) : filtered
    const shown = first.slice(0, limit)
    const inside = filtered.slice(first.length, limit)
    const last = inside.length ? [{ key: 'inside', label: 'Songs and credits', items: inside }] : []
    const all = groupItems(first, query.sort, sortCtx)
    if (all.length < 2 || first.length / all.length < 3)
      return [...(shown.length ? [{ key: 'all', label: '', items: shown }] : []), ...last]
    return [...groupItems(shown, query.sort, sortCtx), ...last]
  }, [filtered, found, limit, query.sort, sortCtx])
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
        <SortPill
          sorts={SORTS.filter((s) => s.key !== 'paid' || paidField !== undefined)}
          sort={query.sort}
          reversed={query.reversed}
          onChange={sortBy}
        />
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
        {together && <WhosePill me={me} others={others} whose={whose} onChange={showWhose} />}
        {items && (
          <span className="ml-auto text-sm text-stone-500 tabular-nums">
            {searching ? (
              `${filtered.length} of ${total}`
            ) : total === items.length ? (
              total
            ) : (
              <span className="block text-right text-xs sm:text-sm">
                <span className="block sm:inline">{plural(total, 'record')}</span>
                <span className="hidden sm:inline">, </span>
                <span className="block sm:inline">{items.length} copies</span>
              </span>
            )}
          </span>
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

  async function bulk(kind: 'remove' | 'move', folderId?: number, onProgress?: (d: number, t: number) => void) {
    // edits still on their way go first, or they'd land on top of this
    if (kind === 'move') await sendUnsent()
    const r = await runBulk(
      mine,
      async (i) => {
        if (kind === 'remove') {
          await deleteInstance(client, username, await targetOf(i))
          await db.collection.delete(i.instanceId)
          await forgetCopy(i.instanceId)
        } else {
          await editInstance(client, username, await targetOf(i), { folder_id: folderId })
          await db.collection.update(i.instanceId, { folderId })
        }
      },
      onProgress,
    )
    invalidateCollectionMeta()
    const done = `${kind === 'remove' ? 'Removed' : 'Moved'} ${plural(r.done.length, 'record')}`
    if (r.failed.length) toast(`${done}. ${r.failed.length} failed: ${r.failed[0].error}`, { tone: 'error' })
    else toast(done, { tone: 'success' })
    setSelected(null)
  }

  async function editFields(changes: Record<number, string>, onProgress: (d: number, t: number) => void) {
    let changed = 0
    await sendUnsent()
    const r = await runBulk(
      mine,
      async (i) => {
        const wrote = await applyFields(
          i.fields,
          changes,
          async (id, v) => setFieldValue(client, username, await targetOf(i), id, v),
          (written) => db.collection.update(i.instanceId, (row) => void Object.assign(row.fields, written)),
        )
        if (wrote) changed++
      },
      onProgress,
    )
    const same = r.done.length - changed
    const updated = `Updated ${plural(changed, 'record')}`
    if (r.failed.length) toast(`${updated}. ${r.failed.length} failed: ${r.failed[0].error}`, { tone: 'error' })
    else if (!changed) toast(`Nothing to change. ${same === 1 ? 'It' : 'They'} already had those values.`, { tone: 'success' })
    else toast(`${updated}${same ? `. ${same} already matched.` : ''}`, { tone: 'success' })
    setSelected(null)
  }

  const selectActions = (
    <>
      <button
        type="button"
        onClick={() => setSelected(new Set(chosenCount === filtered.length ? [] : filtered.map((i) => i.instanceId)))}
        className="rounded-lg px-2 py-1.5 text-sm font-medium"
      >
        {chosenCount === filtered.length ? 'Select none' : 'Select all'}
      </button>
      <button type="button" onClick={() => setSelected(null)} className="rounded-lg px-2 py-1.5 text-sm font-semibold">
        Done
      </button>
    </>
  )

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

  const actions = selected ? (
    selectActions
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

  // what's typed, looked for on all of Discogs, or the page of whoever a record linked to
  const theirPage = query.exact && discogsPage(query.exact)
  const onDiscogs = `/results?q=${encodeURIComponent(query.q)}`
  const readSoFar = `Songs and credits are still loading for ${plural(unread, 'record')}.`

  let body
  if (!items) {
    body = <Spinner />
  } else if (!fresh) {
    // Discogs asks apps not to show data more than 6 hours old
    body = session.expired ? (
      <div className="py-6">
        <Notice tone="info">Log in again to see your collection.</Notice>
      </div>
    ) : sync.running ? (
      <Spinner label={sync.total > 1 ? `Syncing your collection (${sync.done} of ${sync.total})` : 'Syncing your collection'} />
    ) : (
      <div className="space-y-3 py-6">
        <Notice tone={sync.error ? 'error' : 'info'}>
          {sync.error ? `Couldn’t update your collection: ${sync.error}` : 'Your collection is out of date.'}
        </Notice>
        <Button onClick={() => sync.refresh()}>Refresh now</Button>
      </div>
    )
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
        {byValue && currency && prices && <PriceCoverage items={own} prices={prices} currency={currency} />}
        {groups.map((g) => (
          <section key={g.key} className="mb-6">
            {g.label && (
              <h2 className="mb-2 flex items-baseline justify-between gap-3 text-sm font-semibold text-stone-500">
                <span>{g.label}</span>
                {groupTotal(g.items) && <span className="font-normal tabular-nums">{groupTotal(g.items)}</span>}
              </h2>
            )}
            {view === 'grid' ? (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {g.items.map((i) => (
                  <GridTile
                    key={i.instanceId}
                    item={i}
                    note={noteOf(i)}
                    found={found.get(i.instanceId)}
                    lentTo={lentTo(i)}
                    owner={ownerOf(i)}
                    onPlay={() => quickPlay(i)}
                    playing={playingId === i.instanceId}
                    selected={selected?.has(i.instanceId)}
                    onSelect={selected ? () => toggle(i.instanceId) : undefined}
                  />
                ))}
              </ul>
            ) : (
              <List>
                {g.items.map((i) => (
                  <ListRow
                    key={i.instanceId}
                    item={i}
                    note={noteOf(i)}
                    found={found.get(i.instanceId)}
                    noteDetail={nowOf(i)}
                    lentTo={lentTo(i)}
                    owner={ownerOf(i)}
                    onPlay={() => quickPlay(i)}
                    playing={playingId === i.instanceId}
                    selected={selected?.has(i.instanceId)}
                    onSelect={selected ? () => toggle(i.instanceId) : undefined}
                  />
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
          onRun={bulk}
          onEdit={editFields}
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
