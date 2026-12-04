import { DiscogsError, type DiscogsClient } from '../api/discogs/client'
import { getMaster, getRelease } from '../api/discogs/endpoints'
import { CATALOG_MAX_AGE } from '../db/cache'
import { db, type LibraryItem, type MasterYear } from '../db/db'
import { dueOf, type Due } from './due'

// A record's year on Discogs is when that pressing came out, so a 2023 reissue of a 1973
// album says 2023. The album's master has the original year. Platter keeps those years
// next to the collection and refreshes them in the background, like prices.
//
// Release dates are CC0 under the Discogs API terms (prices and images aren't), and an
// album's year hardly ever changes, so these are checked monthly rather than every six
// hours, outlast signing out, and travel in Platter's CSV export.
// Masters in the collection without a year checked in the last month. Ones saved before dates
// were kept (no main release, no date) count as missing, so they catch up once.
export async function staleMasters(now = Date.now()): Promise<Due[]> {
  const at = new Map((await db.masters.toArray()).filter((m) => m.main !== undefined || m.date).map((m) => [m.masterId, m.at]))
  const ids = (await db.collection.toArray()).map((i) => i.masterId).filter(Boolean)
  return dueOf(ids, at, CATALOG_MAX_AGE, now)
}

// "1973-03-24" or "1973-03" from a release's date, when its year is the album's. Discogs writes
// unknown parts as 00, and a year alone adds nothing to what the master says.
export function originalDate(released: string | undefined, year: number): string | undefined {
  const [y, m, d] = (released ?? '').split('-').map(Number)
  if (!year || y !== year || !m) return undefined
  const pad = (n: number) => String(n).padStart(2, '0')
  return d ? `${y}-${pad(m)}-${pad(d)}` : `${y}-${pad(m)}`
}

// The master only has a year. Its main release (usually the first pressing) has the date, which
// is looked up once and kept until Discogs picks a different main release.
export async function fetchMasterYear(client: DiscogsClient, masterId: number, now = Date.now) {
  const before = await db.masters.get(masterId)
  let year = 0
  let main = 0
  try {
    const m = await getMaster(client, masterId)
    year = m.year || 0
    main = m.main_release || 0
  } catch (e) {
    // a master that's gone just has no year; anything else is worth stopping for
    if (!(e instanceof DiscogsError && e.status === 404)) throw e
  }
  const same = before?.main === main && before.year === year
  let date = same ? before.date : undefined
  let requests = 1
  if (main && year && !same) {
    requests++
    try {
      date = originalDate((await getRelease(client, main)).released, year)
    } catch (e) {
      if (!(e instanceof DiscogsError && e.status === 404)) throw e
    }
  }
  await db.masters.put({ masterId, year, main, ...(date && { date }), at: now() })
  return { requests }
}

export function withOriginalYears(items: LibraryItem[], masters: MasterYear[]): LibraryItem[] {
  const known = new Map(masters.filter((m) => m.year).map((m) => [m.masterId, m]))
  return items.map((i) => {
    const m = known.get(i.masterId)
    return m ? { ...i, originalYear: m.year, ...(m.date && { originalDate: m.date }) } : i
  })
}

// The collection with original years filled in
export async function libraryItems(): Promise<LibraryItem[]> {
  const [items, masters] = await Promise.all([db.collection.toArray(), db.masters.toArray()])
  return withOriginalYears(items, masters)
}
