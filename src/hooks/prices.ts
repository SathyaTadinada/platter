import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { DiscogsClient } from '../api/discogs/client'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { fetchContents, staleContents } from '../lib/contents'
import { fetchMasterYear, staleMasters } from '../lib/masters'
import { backgroundGapMs, fetchPrice } from '../lib/pricing'
import { fetchLength, staleLengths } from '../lib/stylus'
import { dueOf } from '../lib/due'
import { DISCOGS_MAX_AGE } from '../db/cache'
import { backgroundHeld } from '../lib/task'
import { isFresh, type PriceEntry } from '../lib/value'
import { useProfile } from './discogsProfile'
import { useSignedIn } from './session'

// One price check at a time, shared by every screen, so it keeps going while
// you move around the app.
type CheckState = {
  running: boolean
  stage: 'years' | 'lengths' | 'prices'
  done: number
  total: number
  error: string | null
}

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

type CatchUp = {
  stage?: CheckState['stage']
  due: { id: number; upkeep: boolean }[]
  gets: (id: number) => { path: string; query?: Record<string, string> }[] // what it asks Discogs for
  fetch: (id: number) => Promise<number> // how many requests it took
  giveWay?: () => boolean // stop early for something more pressing
}

const SIGN_AHEAD = 20 // requests signed together, a little before they're made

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
    // Looks up each of a list of things, one after another. Without a stage it goes on unseen.
    const catchUp = async ({ stage, due, gets, fetch, giveWay = () => false }: CatchUp) => {
      if (!due.length || stopRequested) return
      if (stage) set({ running: true, stage, done: 0, total: due.length, error: null })
      try {
        for (const [i, { id, upkeep }] of due.entries()) {
          if (giveWay() || !(await wait())) break
          if (i % SIGN_AHEAD === 0) await bg.prepare(due.slice(i, i + SIGN_AHEAD).flatMap((d) => gets(d.id)))
          const requests = await fetch(id)
          if (stage) set({ done: state.done + 1 })
          await sleep(backgroundGapMs(client, upkeep) * requests)
        }
      } finally {
        if (stage) set({ running: false })
      }
    }
    const release = (id: number) => [{ path: `/releases/${id}` }]
    // only prices say when they fail: the rest is tried again next time
    const quietly = (work: Promise<void>) => work.catch(() => {})

    // original years first: there's one per album, and the collection's decades depend on them
    await quietly(
      catchUp({
        stage: 'years',
        due: await staleMasters(),
        gets: (id) => [{ path: `/masters/${id}` }],
        fetch: async (id) => (await fetchMasterYear(bg, id)).requests,
      }),
    )
    // then running times of played records, for stylus hours
    await quietly(catchUp({ stage: 'lengths', due: await staleLengths(), gets: release, fetch: (id) => fetchLength(bg, id).then(() => 1) }))
    await catchUp({
      stage: 'prices',
      due: todo,
      gets: (id) => [
        { path: `/marketplace/stats/${id}`, query: { curr_abbr: currency } },
        { path: `/marketplace/price_suggestions/${id}` },
      ],
      fetch: async (id) => (await fetchPrice(bg, id, currency)).requests,
    })
    // last, what's on each record, so Collection can be searched by song and credit. It takes a request
    // for every record, so it doesn't count as running, and prices asked for meanwhile go ahead of it.
    await quietly(
      catchUp({
        due: await staleContents(),
        gets: release,
        fetch: (id) => fetchContents(bg, id).then(() => 1),
        giveWay: () => pending !== null,
      }),
    )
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
  // the new one is in, and taking it for this release's would mean fetching a price that's fresh.
  // A kept one that isn't fresh waits for the database, which may have a newer one.
  const found = useKept(
    `price ${releaseId}`,
    async () => ({ releaseId, entry: releaseId ? ((await db.prices.get(releaseId)) ?? null) : null }),
    [releaseId],
    ({ entry }) => Boolean(entry && currency && isFresh(entry, currency)),
  )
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

  // The same for what's on them, a housemate's included. A try that gets nowhere waits for the next sync.
  const unread = useLiveQuery(async () => {
    const [mine, theirs, known] = await Promise.all([
      db.collection.toArray(),
      db.housemates.toArray(),
      db.contents.toCollection().primaryKeys(),
    ])
    const have = new Set(known)
    return [...new Set([...mine, ...theirs].map((i) => i.releaseId))].filter((id) => !have.has(id)).join(',')
  }, [])
  const tried = useRef('')
  useEffect(() => {
    if (!unread || unread === tried.current || key || !currency || session.expired) return
    const t = setTimeout(() => {
      if (busy) return // it's what's being done, or comes after
      tried.current = unread
      checkPrices(client, [], currency)
    }, 3000)
    return () => clearTimeout(t)
  }, [unread, key, currency, client, session.expired])
}
