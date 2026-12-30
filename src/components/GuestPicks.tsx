import { useLiveQuery } from 'dexie-react-hooks'
import { Disc3, Printer, Share, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'wouter'
import { db, type LibraryItem } from '../db/db'
import { useCloud } from '../hooks/cloud'
import { useLogPlay } from '../hooks/plays'
import { usePolling } from '../hooks/polling'
import { statusOf, whyNot, type CloudApi } from '../lib/cloudApi'
import { forgetGuests, guestLink, guestSheet, guestsNow, parseGuests, showGuests, subscribeGuests, type GuestSession } from '../lib/guests'
import { recordHref } from '../lib/household'
import { LOGO, qr } from '../lib/qr'
import { Cover } from './Cover'
import { PrintedCode } from './PrintedCode'
import { shareLink } from './ShareButton'
import { Sheet } from './Sheet'
import { toast } from './Toaster'
import { Button, IconButton, List, Spinner } from './ui'

const OPEN = 15_000 // how often to look while the sheet is open, which can be all evening
const CLOSED = 30_000

// Record Requests on the device that opened them: what's being asked for, wherever in the app you are
export function GuestPicks() {
  const { api } = useCloud()
  const session = parseGuests(useSyncExternalStore(subscribeGuests, guestsNow))
  const sheet = useSyncExternalStore(subscribeGuests, guestSheet)
  if (sheet === 'starting') {
    return (
      <Sheet title="Record Requests" width="md" onClose={() => {}}>
        <Spinner />
      </Sheet>
    )
  }
  return api && session && <Open key={session.code + session.until} api={api} session={session} shown={sheet === 'open'} />
}

function Open({ api, session, shown }: { api: CloudApi; session: GuestSession; shown: boolean }) {
  const { log, busy } = useLogPlay()
  const [printing, setPrinting] = useState(false)
  const [waiting, setWaiting] = useState<number[]>([])
  const answers = useRef(new Map<number, 'played' | 'dismissed'>()) // sent again if they turn out not to have got there
  const known = useRef<Set<number> | null>(null)
  const showing = useRef(shown)
  showing.current = shown

  const over = useCallback(() => {
    showGuests('closed')
    forgetGuests()
  }, [])
  useEffect(() => {
    const t = setTimeout(over, session.until - Date.now())
    return () => clearTimeout(t)
  }, [session.until, over])

  const answer = useCallback(
    async (record: number, state: 'played' | 'dismissed') => {
      answers.current.set(record, state)
      setWaiting((w) => w.filter((id) => id !== record))
      await api.answerGuest(record, state).catch(() => {})
    },
    [api],
  )

  const look = useCallback(async () => {
    let asked: number[]
    try {
      asked = (await api.guestRequests()).waiting
    } catch (e) {
      if (statusOf(e) === 404) over() // ended, or opened on another device
      return
    }
    const now: number[] = []
    for (const id of asked) {
      const state = answers.current.get(id)
      // sold or taken out of the collection since
      const missing = !state && !(await db.collection.get(id))
      if (state || missing) void answer(id, state ?? 'dismissed')
      else now.push(id)
    }
    const fresh = known.current ? now.filter((id) => !known.current!.has(id)) : []
    known.current = new Set(now)
    setWaiting(now)
    if (!fresh.length || showing.current) return
    const item = await db.collection.get(fresh[0])
    toast(fresh.length > 1 ? `Guests asked for ${fresh.length} records` : `A guest asked for ${item!.title}`, {
      action: { label: 'View', onClick: () => showGuests('open') },
    })
  }, [api, answer, over])
  usePolling(look, shown ? OPEN : CLOSED)

  const items = useLiveQuery(async () => (await db.collection.bulkGet(waiting)).filter((i) => i !== undefined), [waiting]) ?? []

  async function play(item: LibraryItem) {
    if (!(await log(item))) return
    void answer(item.instanceId, 'played')
    showGuests('closed')
  }
  async function end() {
    try {
      await api.endGuests()
      over()
    } catch (e) {
      showGuests('closed')
      toast(`Couldn’t end Record Requests. ${whyNot(e)}`, { tone: 'error' })
    }
  }

  return (
    <div className="flex justify-center px-4">
      <button
        type="button"
        onClick={() => showGuests('open')}
        className="pointer-events-auto relative flex items-center gap-2 rounded-full bg-stone-900 px-4 py-2 text-xs font-medium text-stone-100 tabular-nums shadow-lg ring-1 ring-white/10 after:absolute after:inset-x-0 after:-inset-y-1.5 dark:bg-stone-800"
      >
        <Users size={14} aria-hidden />
        {waiting.length ? `${waiting.length} asked for` : 'Record Requests'}
      </button>
      {shown && printing && <PrintedCode api={api} onClose={() => setPrinting(false)} />}
      {shown && !printing && (
        <Sheet
          title="Record Requests"
          width="md"
          onClose={() => showGuests('closed')}
          bodyClassName="space-y-5 p-5"
          footer={
            <Button variant="secondary" className="w-full" onClick={end}>
              End Record Requests
            </Button>
          }
        >
          {items.length > 0 && (
            <List>
              {items.map((i) => (
                <div key={i.instanceId} className="flex items-center gap-1 py-2 pr-2 pl-3">
                  <Link
                    href={recordHref(i)}
                    onClick={() => showGuests('closed')}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <Cover item={i} small className="size-11 shrink-0 rounded-md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{i.title}</span>
                      <span className="block truncate text-xs text-stone-500">{i.artist}</span>
                    </span>
                  </Link>
                  <IconButton label={`Not now, ${i.title}`} onClick={() => answer(i.instanceId, 'dismissed')}>
                    <X size={20} />
                  </IconButton>
                  <Button haptic size="sm" disabled={busy} onClick={() => play(i)}>
                    <Disc3 size={16} aria-hidden />
                    <span>
                      Play<span className="sr-only"> {i.title}</span>
                    </span>
                  </Button>
                </div>
              ))}
            </List>
          )}
          <Code session={session} onPrint={() => setPrinting(true)} />
        </Sheet>
      )}
    </div>
  )
}

const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

function Code({ session, onPrint }: { session: GuestSession; onPrint: () => void }) {
  const link = guestLink(session.code)
  const squares = useMemo(() => qr(link), [link])
  const middle = squares ? (squares.length - LOGO) / 2 : 0
  const covered = (n: number) => n >= middle && n < middle + LOGO
  return (
    <div className="space-y-4 text-center">
      {squares && (
        // always dark on white, which every camera reads, with the edge it needs
        <svg
          role="img"
          aria-label="QR code for guests to scan"
          viewBox={`-4 -4 ${squares.length + 8} ${squares.length + 8}`}
          shapeRendering="crispEdges"
          className="mx-auto w-full max-w-64 rounded-2xl bg-white ring-1 ring-stone-200"
        >
          <path
            d={squares.flatMap((row, y) => row.map((on, x) => (on && !(covered(x) && covered(y)) ? `M${x} ${y}h1v1h-1z` : ''))).join('')}
            fill="#000"
          />
          <Disc3 x={middle + 0.5} y={middle + 0.5} size={LOGO - 1} strokeWidth={2.25} shapeRendering="auto" className="text-accent-700" />
        </svg>
      )}
      <p className="text-sm text-stone-500 tabular-nums">Open until {time(session.until)}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => shareLink(link, 'Request a record')}>
          <Share size={16} aria-hidden />
          Share link
        </Button>
        <Button variant="secondary" size="sm" onClick={onPrint}>
          <Printer size={16} aria-hidden />
          Printed code
        </Button>
      </div>
    </div>
  )
}
