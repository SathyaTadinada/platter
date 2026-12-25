import type { DiscogsClient } from '../api/discogs/client'
import { getCollectionPage, getNewest, getOwnedInstances, getWantsPage } from '../api/discogs/endpoints'
import { db, getSetting, setSetting, type LibraryItem, type WantItem } from '../db/db'
import { applyCoverChoices } from './covers'
import { toLibraryItem, wantFromApi } from './library'
import { awaitPlayFields, noticedPlays } from './plays'
import { copiesWithUnsent, wantsWithUnsent } from './unsent'

export const SYNC_MAX_AGE = 6 * 60 * 60 * 1000
// how long a refresh waits for the play count fields before it stops looking for plays logged elsewhere
const FIELDS_WAIT = 15_000

type Progress = (done: number, total: number) => void

async function allPages<T>(fetchPage: (page: number) => Promise<{ items: T[]; pages: number }>, onProgress?: Progress) {
  const out: T[] = []
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    const r = await fetchPage(page)
    pages = r.pages
    out.push(...r.items)
    onProgress?.(page, pages)
  }
  return out
}

// Changes made here while the pages were loading, which what came back may not have yet: they win over it,
// and the rest is as Discogs has it. was: what was here before asking.
export function keepChanges<T extends object>(was: T[], now: T[], fetched: T[], idOf: (item: T) => number): T[] {
  const [before, here] = [was, now].map((list) => new Map(list.map((i) => [idOf(i), i])))
  const out = new Map<number, T>()
  for (const item of fetched) {
    const [old, mine] = [before.get(idOf(item)), here.get(idOf(item))]
    if (old && !mine) continue // removed here
    out.set(idOf(item), mine ? withChanges(old, mine, item) : item)
  }
  // added here
  for (const [id, item] of here) if (!before.has(id) && !out.has(id)) out.set(id, item)
  return [...out.values()]
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

function withChanges<T extends object>(old: T | undefined, mine: T, item: T): T {
  if (same(old, mine)) return item
  const out = { ...item }
  for (const key of new Set([...Object.keys(old ?? {}), ...Object.keys(mine)]) as Set<keyof T>) {
    if (key === 'fields')
      out[key] = withChanges((old?.[key] ?? {}) as object, (mine[key] ?? {}) as object, (item[key] ?? {}) as object) as T[keyof T]
    // a copy added here has little filled in, so only its fields count
    else if (!old || same(old[key], mine[key])) continue
    else if (mine[key] === undefined) delete out[key]
    else out[key] = mine[key]
  }
  return out
}

// Whether the account being synced is still the one signed in. Signing out clears this browser, and
// nothing that was on its way may be saved after that.
type Still = () => boolean

// Pulls the whole collection for the library and ownership checks.
export async function syncCollection(client: DiscogsClient, username: string, onProgress?: Progress, still: Still = () => true) {
  // plays logged somewhere else since the last refresh are found by the play count going up, which
  // needs to know the play count fields; they usually arrive while the pages load
  const fields = awaitPlayFields(FIELDS_WAIT)
  const started = Date.now()
  // changes sent while the pages load may be too late for them, so what's unsent now counts as well as what is then
  const unsent = await db.unsent.toArray()
  const was = await db.collection.toArray()
  const items = await allPages<LibraryItem>(async (page) => {
    const r = await getCollectionPage(client, username, page)
    return { pages: r.pagination.pages, items: r.releases.map(toLibraryItem) }
  }, onProgress)
  const withCovers = await applyCoverChoices(items)
  const ids = await fields
  const since = (await getSetting<number>('collectionSyncedAt')) ?? 0
  await db.transaction('rw', [db.collection, db.plays, db.settings, db.unsent], async () => {
    if (!still()) return
    const now = await db.collection.toArray()
    if (was.length && !now.length) return // signed out, so there's nothing to keep up to date
    const kept = keepChanges(was, now, copiesWithUnsent(withCovers, unsent), (i) => i.instanceId)
    const latest = copiesWithUnsent(kept, await db.unsent.toArray())
    const found = ids && since ? noticedPlays(now, latest, await db.plays.toArray(), ids, since) : []
    await db.collection.clear()
    await db.collection.bulkPut(latest)
    if (found.length) await db.plays.bulkAdd(found)
    // from the start: a play logged since may not be in the counts that came back (see trimPlays)
    await setSetting('collectionSyncedAt', started)
  })
  return items.length
}

// Whether records were added or removed somewhere else, from one small request: the count and the newest
// ones have to match what's here. Edits to a record don't show up this way. Returns what Discogs has, to
// save as 'collectionSeen' once it's loaded, or null when there's nothing to load. The same answer never
// asks for a second load, in case Discogs' count and its list don't agree.
export async function changedElsewhere(client: DiscogsClient, username: string): Promise<string | null> {
  const { pagination, releases } = await getNewest(client, username)
  const newest = releases.map((r) => r.instance_id)
  // read after the answer, so anything added here meanwhile counts
  const [count, here] = await Promise.all([db.collection.count(), db.collection.bulkGet(newest)])
  if (count === pagination.items && here.every(Boolean)) return null
  const seen = `${pagination.items}:${newest.join()}`
  return seen === (await getSetting<string>('collectionSeen')) ? null : seen
}

// Fetches just these releases' copies, after adding a few records. One request each, so it's only
// worth it while that's fewer than reloading the whole collection a page at a time.
export async function refreshReleases(client: DiscogsClient, username: string, releaseIds: number[], still: Still = () => true) {
  const pages = Math.max(1, Math.ceil((await db.collection.count()) / 100))
  if (releaseIds.length >= pages) return false
  for (const id of releaseIds) {
    const here = () => db.collection.where('releaseId').equals(id).toArray()
    const unsent = await db.unsent.toArray()
    const was = await here()
    const r = await getOwnedInstances(client, username, id)
    const items = await applyCoverChoices(r.releases.map(toLibraryItem))
    await db.transaction('rw', db.collection, db.unsent, async () => {
      if (!still()) return
      const kept = keepChanges(was, await here(), copiesWithUnsent(items, unsent), (i) => i.instanceId)
      await db.collection.bulkPut(copiesWithUnsent(kept, await db.unsent.toArray()))
    })
  }
  return true
}

export async function syncWants(client: DiscogsClient, username: string, onProgress?: Progress, still: Still = () => true) {
  const unsent = await db.unsent.toArray()
  const was = await db.wants.toArray()
  const items = await allPages<WantItem>(async (page) => {
    const r = await getWantsPage(client, username, page)
    return {
      pages: r.pagination.pages,
      items: r.wants.map(wantFromApi),
    }
  }, onProgress)
  await db.transaction('rw', db.wants, db.settings, db.unsent, async () => {
    if (!still()) return
    const kept = keepChanges(was, await db.wants.toArray(), wantsWithUnsent(items, unsent), (w) => w.releaseId)
    const latest = wantsWithUnsent(kept, await db.unsent.toArray())
    await db.wants.clear()
    await db.wants.bulkPut(latest)
    await setSetting('wantsSyncedAt', Date.now())
  })
  return items.length
}

export async function isStale(key: 'collectionSyncedAt' | 'wantsSyncedAt', now = Date.now()) {
  const at = await getSetting<number>(key)
  return !at || now - at > SYNC_MAX_AGE
}
