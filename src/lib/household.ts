import { db, getSetting, setSetting, type HousemateItem, type LibraryItem } from '../db/db'
import type { CollectionField } from '../api/discogs/types'
import type { CloudApi, HouseholdRow, HouseholdState, HouseholdStylus } from './cloudApi'
import type { FieldMatch } from './fields'
import { andList } from './format'
import { libraryItems } from './masters'
import { copyable, copyOf, rowMark, type CopyChoice } from './profile'
import { stylusDays, stylusSettings } from './stylus'

// The household: other people's records, kept beside your collection and never in it. This device sends
// what's in your collection as it changes, and keeps a copy of what the others send, so Collection,
// Scan, and the rest work the same offline.

export const HOUSEHOLD = 'household' // the last state the server gave, for opening offline
const CURSORS = 'householdCursors' // how far each housemate's records have been read
export const SHARED = 'householdSent' // what this device last sent
const STYLUS = 'householdStylus' // the shared stylus, as last read
const STYLUS_SENT = 'householdStylusSent' // a mark of the hours this device last sent
const FULL_EVERY = 7 * 24 * 60 * 60_000
const PAGE = 200 // the server takes this many rows at a time

export const NOBODY: HouseholdState = { members: [], sent: [], invites: [], sharing: { details: [], hiddenCrates: [] } }

// Whether there's anyone to send records to. Someone who's been invited counts: they can't read any of it
// until they join, and then it's all there, whether or not this app is open.
export const hasCompany = (s?: HouseholdState) => Boolean(s?.members.some((m) => m.you) && s.members.length + s.sent.length > 1)

// Whether the account it's for is still signed in. Nothing may be saved after signing out.
type Still = () => boolean

// ---- sending yours ----

type Shared = Omit<HousemateItem, 'owner' | 'instanceId'>

// A copy as housemates get it: Discogs' catalog details, and what you chose to show about your copy.
// Which crate it's in and everything else stays yours.
const shared = (r: LibraryItem, choice?: CopyChoice): Shared => ({
  releaseId: r.releaseId,
  masterId: r.masterId,
  title: r.title,
  artist: r.artist,
  year: r.year,
  thumb: r.thumb,
  cover: r.cover,
  label: r.label,
  catno: r.catno,
  format: r.format,
  formatNames: r.formatNames,
  formatTags: r.formatTags,
  genres: r.genres,
  styles: r.styles,
  dateAdded: r.dateAdded,
  originalYear: r.originalYear,
  originalDate: r.originalDate,
  copy: copyOf(r, choice),
})

// joinedAt: which stay in a household it was for. choice: what was being shared. full: when it was last
// checked against what the server has, or 0 while that's still to do.
type Sent = { joinedAt: number; choice: string; rows: Record<string, string>; full: number }

async function readAll(api: CloudApi, username: string, from: number, onPage: (rows: HouseholdRow[]) => unknown) {
  let after = from
  for (let more = true; more;) {
    const page = await api.householdRows(username, after)
    await onPage(page.rows)
    after = page.seq
    more = page.more
  }
  return after
}

// Sends what changed in your collection since this device last sent it. The first time, and once a week,
// it goes by what the server has instead, so records another device sent aren't sent again and ones
// removed while this one was closed go too. That needs a collection loaded since the last send from
// anywhere: an older one doesn't know about records your other devices have added, and would take them down.
// now: you've just changed what's shared here, so it goes up whatever this device has.
export async function publishHousehold(
  api: CloudApi,
  state: HouseholdState,
  { choice, picture, now = false, still = () => true }: { choice?: CopyChoice; picture?: string; now?: boolean; still?: Still },
  at = Date.now(),
): Promise<number> {
  const me = state.members.find((m) => m.you)
  const syncedAt = await getSetting<number>('collectionSyncedAt')
  if (!me || !hasCompany(state) || !syncedAt) return 0

  const hidden = new Set(state.sharing.hiddenCrates)
  const rows = new Map(
    (await libraryItems()).filter((i) => !hidden.has(i.folderId)).map((i) => [String(i.instanceId), JSON.stringify(shared(i, choice))]),
  )
  const marks = Object.fromEntries([...rows].map(([key, value]) => [key, rowMark(value)]))
  const chosen = JSON.stringify(state.sharing)
  const save = (full: number, rows = marks) =>
    still() ? setSetting(SHARED, { joinedAt: me.joinedAt, choice: chosen, rows, full } satisfies Sent) : undefined

  const sent = await getSetting<Sent>(SHARED)
  const usable = sent?.joinedAt === me.joinedAt && sent.choice === chosen ? sent : undefined
  let before = usable?.rows ?? {}
  let full = usable?.full ?? 0
  if (now || !full || at - full >= FULL_EVERY) {
    if (now || !me.publishedAt || syncedAt > me.publishedAt) {
      before = {}
      await readAll(api, me.username, 0, (page) => {
        for (const r of page) {
          if (r.value === null) delete before[r.key]
          else before[r.key] = rowMark(r.value)
        }
      })
      full = at
    } else if (!usable) {
      // what this device changes from here on still goes up straight away
      await save(0)
      return 0
    }
  }

  const changes: HouseholdRow[] = []
  for (const [key, value] of rows) if (before[key] !== marks[key]) changes.push({ key, value })
  for (const key of Object.keys(before)) if (!(key in marks)) changes.push({ key, value: null })
  const newPicture = picture && picture !== me.picture ? picture : undefined
  if (changes.length || newPicture || !me.publishedAt) {
    // what's up so far, saved as it goes, so one that's cut off carries on from there. Starting over
    // would find something just sent and take the rest to be there too.
    const up = { ...before }
    await save(full, up)
    for (let i = 0; i === 0 || i < changes.length; i += PAGE) {
      if (!still()) return 0
      const page = changes.slice(i, i + PAGE)
      await api.publishHousehold(page, newPicture)
      for (const { key, value } of page) {
        if (value === null) delete up[key]
        else up[key] = marks[key]
      }
      if (i + PAGE < changes.length) await save(full, up)
    }
  }
  await save(full)
  return changes.length
}

// ---- keeping theirs ----

type Cursors = Record<string, { joinedAt: number; seq: number }>

// Brings in what the others changed, and lets go of anyone who's no longer in the household
export async function pullHousehold(api: CloudApi, state: HouseholdState, still: Still = () => true) {
  const others = state.members.filter((m) => !m.you)
  const cursors = (await getSetting<Cursors>(CURSORS)) ?? {}
  const next: Cursors = {}
  for (const m of others) if (cursors[m.username]?.joinedAt === m.joinedAt) next[m.username] = cursors[m.username]
  const gone = Object.keys(cursors).filter((name) => !next[name])
  if (gone.length) {
    await db.transaction('rw', db.housemates, db.settings, async () => {
      if (!still()) return
      await db.housemates.where('owner').anyOf(gone).delete()
      await setSetting(CURSORS, next)
    })
  }
  for (const { username, joinedAt, seq } of others) {
    const from = next[username]?.seq ?? 0
    if (seq <= from) continue
    const after = await readAll(api, username, from, async (rows) => {
      const [kept, removed] = [rows.filter((r) => r.value !== null), rows.filter((r) => r.value === null)]
      await db.transaction('rw', db.housemates, async () => {
        if (!still()) return
        await db.housemates.bulkDelete(removed.map((r) => [username, Number(r.key)]))
        await db.housemates.bulkPut(kept.map((r) => ({ ...(JSON.parse(r.value!) as Shared), owner: username, instanceId: Number(r.key) })))
      })
    })
    next[username] = { joinedAt, seq: after }
    if (still()) await setSetting(CURSORS, next)
  }
}

// ---- the stylus ----

export type SharedStylus = HouseholdStylus & { mark: string } // mark: who shares it, and when each part last changed

export const sharedStylus = () => getSetting<SharedStylus | null>(STYLUS)

async function yourDays() {
  const [plays, lengths] = await Promise.all([db.plays.toArray(), db.lengths.toArray()])
  const days = stylusDays(plays, new Map(lengths.map((l) => [l.releaseId, l])))
  return { days, mark: rowMark(JSON.stringify(days)) }
}

export async function startStylus(api: CloudApi) {
  // ones from before stay yours: nobody else was on them
  const [{ days, mark }, { since, lifespan, name, price, currency }] = await Promise.all([yourDays(), stylusSettings()])
  await api.saveStylus({ on: true, days, settings: { fitted: since ?? null, lifespan, details: { name, price, currency } } })
  await setSetting(STYLUS_SENT, mark)
}

// Your hours, when they've changed on this device since it last sent them
export async function publishStylus(api: CloudApi, state: HouseholdState, still: Still = () => true) {
  if (!state.members.find((m) => m.you)?.stylus) return
  const [{ days, mark }, sent] = await Promise.all([yourDays(), getSetting<string>(STYLUS_SENT)])
  // a new device has no plays until they've synced
  if (mark === sent || (!sent && !Object.keys(days).length) || !still()) return
  await api.saveStylus({ days })
  if (still()) await setSetting(STYLUS_SENT, mark)
}

export async function pullStylus(api: CloudApi, state: HouseholdState, still: Still = () => true) {
  const kept = await sharedStylus()
  if (!state.members.find((m) => m.you)?.stylus) {
    if (kept && still()) await db.settings.bulkDelete([STYLUS, STYLUS_SENT])
    return
  }
  const mark = JSON.stringify(state.members.map((m) => [m.username, m.stylus]))
  if (kept?.mark === mark) return
  const latest = await api.householdStylus()
  if (still()) await setSetting(STYLUS, { ...latest, mark } satisfies SharedStylus)
}

// After signing out of the Platter account on this device, or leaving
export async function clearHousehold() {
  await db.transaction('rw', db.housemates, db.settings, async () => {
    await db.housemates.clear()
    await db.settings.bulkDelete([HOUSEHOLD, CURSORS, SHARED, STYLUS, STYLUS_SENT])
  })
}

// ---- showing theirs ----

// A housemate's record in the shape of one of yours, so filters, search, and sorts work on both. Details
// they share go under your own fields where the two match.
export function housemateItem(h: HousemateItem, fields: CollectionField[], matches: FieldMatch[]): LibraryItem {
  const { copy, ...item } = h
  const out: LibraryItem = { ...item, folderId: 0, rating: 0, fields: {} }
  for (const c of copyable(copy, fields, matches)) {
    if (c.to === 'rating') out.rating = copy!.rating!
    else out.fields[c.to] = c.value
  }
  return out
}

// Housemates' copies of these releases, or of these albums, straight from the database
export async function housemateCopies(by: 'releaseId' | 'masterId' | 'instanceId', ids: number[]): Promise<LibraryItem[]> {
  return (await db.housemates.where(by).anyOf(ids).toArray()).map((h) => housemateItem(h, [], []))
}

// Whose copies of a release are in the house, and who has another pressing of the album
export type InHousehold = { same: string[]; pressing: string[] }
export type HouseholdIndex = { release: Map<number, string[]>; master: Map<number, string[]> }

export function householdIndex(items: Pick<HousemateItem, 'owner' | 'releaseId' | 'masterId'>[]): HouseholdIndex {
  const [release, master] = [new Map<number, string[]>(), new Map<number, string[]>()]
  const put = (map: Map<number, string[]>, id: number, owner: string) => {
    const owners = map.get(id) ?? []
    if (!owners.includes(owner)) map.set(id, [...owners, owner])
  }
  for (const i of items) {
    put(release, i.releaseId, i.owner)
    if (i.masterId) put(master, i.masterId, i.owner)
  }
  return { release, master }
}

export function inHousehold(index: HouseholdIndex, releaseId: number, masterId?: number): InHousehold {
  const same = index.release.get(releaseId) ?? []
  const pressing = masterId ? (index.master.get(masterId) ?? []).filter((o) => !same.includes(o)) : []
  return { same, pressing }
}

// "sam has this", "sam has another pressing", or nothing
export function householdNote({ same, pressing }: InHousehold): string | undefined {
  const [who, what] = same.length ? [same, 'this'] : [pressing, 'another pressing']
  return who.length ? `${andList(who)} ${who.length > 1 ? 'have' : 'has'} ${what}` : undefined
}

// Who has a record that's shown once for everyone, unless it's only you
// short: how it's marked on a cover, by how many have it when you're one of them, or whose it is
export type WhoHas = { yours: boolean; names: string; short: string }
export function whoHas(yours: boolean, owners: string[]): WhoHas | undefined {
  if (!owners.length) return undefined
  const more = owners.length > 1 ? ` +${owners.length - 1}` : ''
  return { yours, names: andList(yours ? ['You', ...owners] : owners), short: yours ? String(owners.length + 1) : owners[0] + more }
}

// Where a record opens: yours on its own page, a housemate's as the release with their copy on it
export const recordHref = (i: Pick<LibraryItem, 'instanceId'> & Partial<Pick<LibraryItem, 'owner' | 'releaseId'>>) =>
  i.owner ? `/release/${i.releaseId}?home=${encodeURIComponent(i.owner)}&copy=${i.instanceId}` : `/collection/${i.instanceId}`

// Whose records to show: one person's, or everyone's with yours first
export function recordsOf(yours: LibraryItem[], theirs: LibraryItem[], whose: string | undefined, me: string): LibraryItem[] {
  if (whose === me) return yours
  if (whose) return theirs.filter((i) => i.owner === whose)
  return theirs.length ? [...yours, ...theirs] : yours
}
