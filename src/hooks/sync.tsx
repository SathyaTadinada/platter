import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from '../components/Toaster'
import { getProfile } from '../api/discogs/endpoints'
import { DiscogsError, type DiscogsClient } from '../api/discogs/client'
import { forgetDiscogs } from '../db/cache'
import { db, getSetting, setSetting } from '../db/db'
import { flushScrobbles } from '../lib/plays'
import { recordCollectionValue, recordedToday } from '../lib/pricing'
import { checkPrices, stopPriceCheck } from './prices'
import { recheckSession } from '../lib/signIn'
import { changedElsewhere, isStale, syncCollection, syncWants } from '../lib/sync'
import { RETRY_AFTER, useOnReturn } from './onReturn'
import { useSession } from './session'
import { useSendUnsent } from './unsent'

type SyncState = { running: boolean; label: string; done: number; total: number; error: string | null }
type Ctx = SyncState & { sync: (force?: boolean) => Promise<void>; refresh: () => Promise<void> }

const SyncContext = createContext<Ctx | null>(null)
const idle: SyncState = { running: false, label: '', done: 0, total: 0, error: null }

// how long after looking for records added or removed elsewhere before looking again
const LOOK_AGAIN = 60_000

// Keeps the local collection and wantlist index fresh in the background.
export function SyncProvider({ children }: { children: ReactNode }) {
  const { client, session, setSession } = useSession()
  const [state, setState] = useState<SyncState>(idle)
  const busy = useRef(false)
  const syncRef = useRef<(force?: boolean) => Promise<void>>(async () => {})
  const failures = useRef(0)
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined)
  // who's signed in, or null once they've signed out, which a sync still on its way has to notice
  const who = useRef<string | null>(null)
  useLayoutEffect(() => {
    who.current = session?.username ?? null
    return () => {
      who.current = null
    }
  }, [session?.username])
  useSendUnsent(useCallback((username) => who.current === username, []))

  const sync = useCallback(
    // quiet: a forced one nobody asked for, so it says nothing if it fails
    async (force = false, quiet = false) => {
      // nothing goes to Discogs while it isn't accepting the sign-in
      if (!client || !session || session.expired || busy.current) return
      busy.current = true
      const still = () => who.current === session.username
      clearTimeout(retry.current)
      try {
        if (force || (await isStale('collectionSyncedAt'))) {
          setState({ ...idle, running: true, label: 'Syncing your collection' })
          await syncCollection(client, session.username, (done, total) => setState((s) => ({ ...s, done, total })), still)
        }
        if (!still()) return
        if (force || (await isStale('wantsSyncedAt'))) {
          setState({ ...idle, running: true, label: 'Syncing your wantlist' })
          await syncWants(client, session.username, (done, total) => setState((s) => ({ ...s, done, total })), still)
        }
        if (!still()) return
        failures.current = 0
        setState(idle)
        updateValues(client, session.username, still)
      } catch (e) {
        if (!still()) return
        if (e instanceof DiscogsError && (e.status === 401 || e.status === 403)) {
          const next = await recheckSession(client, session)
          if (next) {
            setState(idle)
            setSession(next)
            return
          }
          if (!still()) return
        }
        const message = (e as Error).message
        setState({ ...idle, error: message })
        // usually Discogs' rate limit or a network blip, so try again on its own, backing off.
        // A hidden app catches up when it's back in front.
        const wait = RETRY_AFTER[Math.min(failures.current++, RETRY_AFTER.length - 1)]
        retry.current = setTimeout(() => document.visibilityState === 'visible' && syncRef.current(), wait)
        // an out-of-date collection says so on its own page; otherwise only say when asked
        if (force && !quiet && !(await isStale('collectionSyncedAt'))) {
          toast(`Couldn’t update your collection from Discogs. ${message}`, {
            tone: 'error',
            action: { label: 'Try again', onClick: () => syncRef.current(true) },
          })
        }
      } finally {
        busy.current = false
      }
    },
    [client, session],
  )

  syncRef.current = sync
  const stopRetry = useCallback(() => clearTimeout(retry.current), [])

  // On opening Platter or coming back to it: whatever is out of date, and otherwise a quick look for
  // records added or removed on another device or on Discogs
  const looked = useRef(0)
  const catchUp = useCallback(async () => {
    if (!client || !session || session.expired) return
    const still = () => who.current === session.username
    const syncedAt = () => getSetting<number>('collectionSyncedAt')
    const before = await syncedAt()
    if (!still()) return
    await sync()
    if (!still() || busy.current) return
    if ((await syncedAt()) !== before || Date.now() - looked.current < LOOK_AGAIN) return
    looked.current = Date.now()
    // if this fails there's always the next time, and the collection isn't out of date yet
    const seen = await changedElsewhere(client, session.username).catch(() => null)
    if (!seen || !still()) return
    await sync(true, true)
    if (!still()) return
    if ((await syncedAt()) !== before) await setSetting('collectionSeen', seen)
    else looked.current = 0
  }, [client, session, sync])
  useOnReturn(catchUp, stopRetry)

  // Refresh from Discogs: everything kept from Discogs is out of date, so records ask for their
  // details again when opened, and album years, lengths, and prices are all checked again
  const refresh = useCallback(async () => {
    await setSetting('refreshedAt', Date.now())
    await forgetDiscogs()
    stopPriceCheck()
    await sync(true)
  }, [sync])

  return <SyncContext.Provider value={{ ...state, sync, refresh }}>{children}</SyncContext.Provider>
}

export function useSync() {
  const ctx = useContext(SyncContext)
  if (!ctx) throw new Error('useSync outside SyncProvider')
  return ctx
}

// Keeps value data current without anyone asking: one reading of the total a day
// for the chart, and per-record prices refreshed in the background once they're
// over six hours old. Failures just wait for the next sync.
async function updateValues(client: DiscogsClient, username: string, still: () => boolean) {
  try {
    const currency = (await getProfile(client, username)).curr_abbr ?? 'USD'
    if (!(await recordedToday())) await recordCollectionValue(client, username, currency, undefined, still)
    const ids = (await db.collection.toArray()).map((i) => i.releaseId)
    await flushScrobbles(client).catch(() => {})
    if (!still()) return
    await checkPrices(client, ids, currency)
  } catch {
    // next sync
  }
}
