import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { DiscogsClient } from '../api/discogs/client'
import { useProfile } from '../hooks/discogsProfile'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { fetchMasterYear, staleMasters } from '../lib/masters'
import { backgroundGapMs, fetchPrice } from '../lib/pricing'
import { fetchLength, staleLengths } from '../lib/stylus'
import { dueOf } from '../lib/due'
import { DISCOGS_MAX_AGE } from '../db/cache'
import { backgroundHeld } from '../lib/task'
import { isFresh, type PriceEntry } from '../lib/value'
import { useSignedIn } from './session'

// One price check at a time, shared by every screen, so it keeps going while
// you move around the app.
type CheckState = { running: boolean; stage: 'years' | 'lengths' | 'prices'; done: number; total: number; error: string | null }

let state: CheckState = { running: false, stage: 'prices', done: 0, total: 0, error: null }
let stopRequested = false
// set before the first await, so a second call that arrives meanwhile (a sync and newly
// added records, say) doesn't start its own loop
let busy = false
// a check asked for while one was running, done once that one ends (after Refresh from Discogs, say)
let pending: [DiscogsClient, number[], string] | null = null
const listeners = new Set<() => void>()
const set = (patch: Partial<CheckState>) => {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function checkPrices(client: DiscogsClient, releaseIds: number[], currency: string) {
  if (busy) {
    // added to any waiting already, so a smaller one (the stylus page's) doesn't replace a full one
    pending = [client, [...(pending?.[1] ?? []), ...releaseIds], currency]
    return
  }
  busy = true
  try {
    const priced = new Map((await db.prices.toArray()).filter((p) => p.currency === currency).map((p) => [p.releaseId, p.at]))
    const todo = await dueOf(releaseIds, priced, DISCOGS_MAX_AGE)
    stopRequested = false
    // anything else going on goes first, including the gaps between a bulk action's requests.
    // A hidden app waits too: a tab left open elsewhere would use up the limit Discogs gives the
    // connection, and this device's, if it's on the same one.
    const wait = async () => {
      while ((client.status.active > 0 || backgroundHeld() || document.visibilityState === 'hidden') && !stopRequested) await sleep(500)
      return !stopRequested
    }
    const bg = client.background
    // signs the next few requests together, a little before they're made
    const AHEAD = 20
    const ahead = (i: number, gets: (id: number) => { path: string; query?: Record<string, string> }[], ids: number[]) =>
      i % AHEAD === 0 ? bg.prepare(ids.slice(i, i + AHEAD).flatMap(gets)) : Promise.resolve()
    // original years first: there's one per album, and the collection's decades depend on them
    const masters = await staleMasters()
    if (masters.length) {
      set({ running: true, stage: 'years', done: 0, total: masters.length, error: null })
      try {
        const ids = masters.map((m) => m.id)
        for (const [i, { id, upkeep }] of masters.entries()) {
          if (!(await wait())) break
          await ahead(i, (m) => [{ path: `/masters/${m}` }], ids)
          const { requests } = await fetchMasterYear(bg, id)
          set({ done: state.done + 1 })
          await sleep(backgroundGapMs(client, upkeep) * requests)
        }
      } catch {
        // try again next time
      }
      set({ running: false })
    }
    // then running times of played records, for stylus hours
    const lengths = stopRequested ? [] : await staleLengths()
    if (lengths.length) {
      set({ running: true, stage: 'lengths', done: 0, total: lengths.length, error: null })
      try {
        const ids = lengths.map((l) => l.id)
        for (const [i, { id, upkeep }] of lengths.entries()) {
          if (!(await wait())) break
          await ahead(i, (r) => [{ path: `/releases/${r}` }], ids)
          await fetchLength(bg, id)
          set({ done: state.done + 1 })
          await sleep(backgroundGapMs(client, upkeep))
        }
      } catch {
        // try again next time
      }
      set({ running: false })
    }
    if (todo.length && !stopRequested) {
      set({ running: true, stage: 'prices', done: 0, total: todo.length, error: null })
      const ids = todo.map((t) => t.id)
      for (const [i, { id, upkeep }] of todo.entries()) {
        if (!(await wait())) break
        await ahead(
          i,
          (r) => [{ path: `/marketplace/stats/${r}`, query: { curr_abbr: currency } }, { path: `/marketplace/price_suggestions/${r}` }],
          ids,
        )
        const { requests } = await fetchPrice(bg, id, currency)
        set({ done: state.done + 1 })
        await sleep(backgroundGapMs(client, upkeep) * requests)
      }
      set({ running: false })
    }
  } catch (e) {
    set({ running: false, error: stopRequested ? null : (e as Error).message })
  } finally {
    busy = false
    const next = pending
    pending = null
    if (next) checkPrices(...next)
  }
}

export const stopPriceCheck = () => {
  stopRequested = true
  pending = null
  set({ error: null })
}

export function usePriceCheck() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

// undefined until the profile loads, so nothing gets fetched in the wrong currency
export function useCurrency(): string | undefined {
  const profile = useProfile()
  return profile ? (profile.curr_abbr ?? 'USD') : undefined
}

// Prices fetched in the last six hours, by release
export function useFreshPrices(currency: string | undefined) {
  return useKept(
    `prices ${currency}`,
    async () => {
      if (!currency) return undefined
      const now = Date.now()
      const map = new Map<number, PriceEntry>()
      for (const p of await db.prices.toArray()) if (isFresh(p, currency, now)) map.set(p.releaseId, p)
      return map
    },
    [currency],
  )
}

// One release's price, fetched if there isn't a fresh one
export function usePrice(releaseId: number | undefined, currency: string | undefined) {
  const { client } = useSignedIn()
  // tagged with the release it's for: when releaseId changes, the last answer sticks around until
  // the new one is in, and taking it for this release's would mean fetching a price that's fresh
  const found = useLiveQuery(async () => ({ releaseId, entry: releaseId ? ((await db.prices.get(releaseId)) ?? null) : null }), [releaseId])
  const entry = found && found.releaseId === releaseId ? found.entry : undefined
  const fresh = entry && currency && isFresh(entry, currency) ? entry : undefined
  const missing = entry !== undefined && Boolean(currency) && !fresh
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
    if (releaseId && currency && missing) fetchPrice(client, releaseId, currency).catch(() => setFailed(true))
  }, [client, releaseId, currency, missing])
  return { price: fresh, loading: !failed && (entry === undefined || missing), failed }
}

// Newly added records have no price until the next sync; fetch theirs a few seconds after
// they show up
export function useNewRecordPrices() {
  const { client, session } = useSignedIn()
  const currency = useCurrency()
  const check = usePriceCheck()
  const missing = useLiveQuery(async () => {
    if (!currency) return []
    const priced = new Set((await db.prices.toArray()).filter((p) => p.currency === currency).map((p) => p.releaseId))
    const ids = (await db.collection.toArray()).map((i) => i.releaseId).filter((id) => !priced.has(id))
    return [...new Set(ids)].sort((a, b) => a - b)
  }, [currency])
  const key = missing?.join(',') ?? ''
  useEffect(() => {
    if (!key || !currency || check.running || check.error || session.expired) return
    const t = setTimeout(() => checkPrices(client, key.split(',').map(Number), currency), 3000)
    return () => clearTimeout(t)
  }, [key, currency, client, check.running, check.error, session.expired])
}
