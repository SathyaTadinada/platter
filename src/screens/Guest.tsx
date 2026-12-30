import { Disc3, SearchX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Asked, GuestRecord, GuestState } from '../../worker/guests'
import { Cover } from '../components/Cover'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { Sheet } from '../components/Sheet'
import { SortPill } from '../components/SortPill'
import { toast } from '../components/Toaster'
import { Button, Empty, List, LoadError, Screen, SearchField, Section, Spinner } from '../components/ui'
import { useCloud } from '../hooks/cloud'
import { usePolling } from '../hooks/polling'
import { statusOf, whyNot, type GuestReader } from '../lib/cloudApi'
import type { SortKey } from '../lib/library'
import { arrangeShelf, SHELF_SORTS } from '../lib/profile'
import { coverGrid, CoverTile, LoadMore } from './collection/RecordTiles'

const PER_PAGE = 60
const LOOK = 30_000

const subscribe = (l: () => void) => {
  window.addEventListener('hashchange', l)
  return () => window.removeEventListener('hashchange', l)
}

// Someone's records, for whoever scanned the code on their screen, to ask for one. The code comes after the #,
// so it isn't part of what's asked of the server for the page.
export function Guest() {
  const code = useSyncExternalStore(subscribe, () => location.hash.slice(1))
  const { reader } = useCloud()
  const [found, setFound] = useState<GuestReader | null>(null)
  useEffect(() => {
    // the demo's link works on any device, with nothing behind it
    if (code === 'demo') void import('../demo/guests').then((m) => setFound(m.demoGuest))
    else setFound(reader)
  }, [code, reader])
  return (
    <Screen title="Request a record" width="wide">
      {found ? <Records key={code} code={code} reader={found} /> : <Spinner />}
    </Screen>
  )
}

const says = ({ state, mine }: Asked) =>
  state === 'played' ? 'Played' : state === 'dismissed' ? 'Not this time' : mine ? 'You asked' : 'Asked for'

function Records({ code, reader }: { code: string; reader: GuestReader }) {
  const [records, setRecords] = useState<GuestRecord[] | null>(null)
  const [state, setState] = useState<GuestState | null>(null)
  // closed: the code is a printed one, so it's good again once Record Requests opens
  const [ended, setEnded] = useState<'over' | 'closed' | null>(null)
  const until = useRef(0) // tells one session from the next
  const [error, setError] = useState<Error | null>(null)
  const [tries, setTries] = useState(0)
  const [q, setQ] = useState('')
  const [order, setOrder] = useState<{ sort: SortKey; reversed: boolean }>({ sort: 'artist', reversed: false })
  const [shown, setShown] = useState(PER_PAGE)
  const [picked, setPicked] = useState<GuestRecord | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let gone = false
    const load = async () => {
      const all: GuestRecord[] = []
      for (let page = 0, more = true; more && !gone; page++) {
        const next = await reader.guestRecords(code, page)
        if (gone) return
        all.push(...next.records)
        more = next.more
        setRecords([...all])
        setState(next)
        until.current = next.until
        setEnded(null)
      }
    }
    setError(null)
    load().catch((e: unknown) => {
      if (gone) return
      const status = statusOf(e)
      if (status === 404 || status === 412) setEnded(status === 404 ? 'over' : 'closed')
      else setError(new Error(whyNot(e)))
    })
    return () => {
      gone = true
    }
  }, [reader, code, tries])

  const asked = useMemo(() => new Map(state?.asked.map((a) => [a.record, a])), [state])
  // opened again since, maybe with other records
  const take = useCallback((next: GuestState) => {
    if (next.until === until.current) setState(next)
    else setTries((n) => n + 1)
  }, [])
  const look = useCallback(
    () =>
      reader.guestState(code).then(take, (e: unknown) => {
        const status = statusOf(e)
        if (status === 404 || status === 412) setEnded(status === 404 ? 'over' : 'closed')
      }),
    [reader, code, take],
  )
  const waiting = state?.asked.some((a) => a.mine && a.state === 'waiting')
  usePolling((records && !ended) || ended === 'closed' ? look : undefined, waiting || ended === 'closed' ? LOOK : null)

  const byId = useMemo(() => new Map(records?.map((r) => [r.id, r])), [records])
  const found = useMemo(
    () =>
      arrangeShelf(
        (records ?? []).map((item, n) => ({ key: String(n).padStart(6, '0'), item })),
        q,
        order.sort,
        order.reversed,
      ),
    [records, q, order],
  )
  useEffect(() => setShown(PER_PAGE), [q, order])

  async function change(record: GuestRecord, ask: () => Promise<GuestState>, done?: string) {
    setBusy(true)
    try {
      take(await ask())
      if (done) toast(done, { tone: 'success' })
    } catch (e) {
      const status = statusOf(e)
      if (status === 404 || status === 412) setEnded(status === 404 ? 'over' : 'closed')
      else if (status === 409) toast(`Someone already asked for ${record.title}.`)
      else if (status === 422) toast('You can ask for three at a time.', { tone: 'error' })
      else if (status === 423) toast('That’s all the requests for now.', { tone: 'error' })
      else toast(whyNot(e), { tone: 'error' })
      if (status === 409) void look()
    } finally {
      setBusy(false)
      setPicked(null)
    }
  }

  if (ended) return <Empty icon={Disc3} title={ended === 'over' ? 'This has ended' : 'Record Requests isn’t open right now'} />
  if (!records) return error ? <LoadError error={error} onRetry={() => setTries((n) => n + 1)} /> : <Spinner />
  const yours = state?.asked.filter((a) => a.mine && byId.has(a.record)) ?? []
  const answered = picked && asked.get(picked.id)

  return (
    <>
      {yours.length > 0 && (
        <Section title="You asked for">
          <List>
            {yours.map((a) => {
              const r = byId.get(a.record)!
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setPicked(r)}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50"
                >
                  <Cover item={r} small className="size-11 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-stone-500">{r.artist}</span>
                  </span>
                  <span className="shrink-0 text-sm text-stone-500">{a.state === 'waiting' ? 'Waiting' : says(a)}</span>
                </button>
              )
            })}
          </List>
        </Section>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchField label="Search records" placeholder="Search artist or title…" value={q} onChange={setQ} className="w-full sm:w-80" />
        <SortPill
          sorts={SHELF_SORTS}
          sort={order.sort}
          reversed={order.reversed}
          onChange={(sort, reversed) => setOrder({ sort, reversed })}
        />
        <span className="ml-auto text-sm text-stone-500 tabular-nums sm:ml-2">{found.length}</span>
      </div>
      {error && <LoadError error={error} onRetry={() => setTries((n) => n + 1)} />}
      {!found.length && <Empty icon={SearchX} title="No matches" />}
      <ul className={coverGrid}>
        {found.slice(0, shown).map(({ item }) => {
          const a = asked.get(item.id)
          return (
            <li key={item.id} className="min-w-0">
              <CoverTile item={item} onOpen={() => setPicked(item as GuestRecord)} mark={a && says(a)} />
            </li>
          )
        })}
      </ul>
      {found.length > shown && <LoadMore key={shown} onVisible={() => setShown((n) => n + PER_PAGE)} />}
      <div className="mt-6">
        <DiscogsCredit />
      </div>
      {picked && (
        <Sheet
          title={answered ? says(answered) : 'Ask for this one?'}
          width="md"
          onClose={() => setPicked(null)}
          bodyClassName="p-5 text-center"
          footer={
            !answered ? (
              <Button
                haptic
                className="w-full"
                disabled={busy}
                onClick={() => change(picked, () => reader.askGuest(code, picked.id), `You asked for ${picked.title}`)}
              >
                Ask for it
              </Button>
            ) : answered.mine && answered.state === 'waiting' ? (
              <Button
                haptic
                variant="secondary"
                className="w-full"
                disabled={busy}
                onClick={() => change(picked, () => reader.unaskGuest(code, picked.id))}
              >
                Never mind
              </Button>
            ) : undefined
          }
        >
          <Cover item={picked} className="mx-auto aspect-square w-full max-w-64 rounded-2xl shadow-xl ring-1 ring-black/10" />
          <p className="mt-4 text-xl font-bold tracking-tight">{picked.title}</p>
          <p className="text-stone-600 dark:text-stone-300">{picked.artist}</p>
          <p className="mt-1 text-sm text-stone-500">{[picked.year, picked.format].filter(Boolean).join(' · ')}</p>
        </Sheet>
      )}
    </>
  )
}
