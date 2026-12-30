import { isGone, type DiscogsClient } from '../api/discogs/client'
import { getRelease } from '../api/discogs/endpoints'
import { INVALID_SESSION, LastfmError, scrobble as scrobbleLastfm } from '../api/lastfm'
import { listensFor, submitListens, type Listen } from '../api/listenbrainz'
import { newUid } from '../db/capture'
import { db, getSetting, setSetting, type LibraryItem } from '../db/db'
import { deviceId } from './device'
import { oneTabAtATime } from './lock'
import { turning } from './anniversaries'
import { fieldFor, type FieldMatch } from './fields'
import { wholePlays } from './sides'
import { rememberLength } from './stylus'
import { localDate } from './time'
import { editCopy } from './unsent'

// One logged spin, kept on the device. Sides logged one at a time each get their own, and count as one
// play together (see wholePlays).
export type Play = {
  id?: number
  instanceId: number
  releaseId: number
  at: number
  // field values before this play, so it can be undone
  before: { count?: string; last?: string }
  scrobble?: 'pending' | 'done' // ListenBrainz
  lastfm?: 'pending' | 'done'
  uid?: string // the same play on every device
  device?: string // where it was logged; only that device scrobbles it
  noticed?: true // logged outside Platter, and found when the play count went up (see noticedPlays)
  // only some sides were played: which, and how long they run (for the stylus)
  sides?: string[]
  seconds?: number
  note?: string
}

export const NOTE_MAX = 500

export type PlayedSides = Required<Pick<Play, 'sides' | 'seconds'>>

export type PlayFields = { count?: number; last?: number } // field ids

// null while the custom fields are loading, which isn't the same as not having the fields
export const playFields = (matches: FieldMatch[] | null): PlayFields | null =>
  matches ? { count: fieldFor(matches, 'playCount')?.id, last: fieldFor(matches, 'lastPlayed')?.id } : null

// A value that may not be known yet; get() waits for it. Logging a play waits for the field
// ids this way, so a play logged right away still reaches Discogs.
export function latch<T>() {
  let value: { v: T } | null = null
  const waiting: ((v: T) => void)[] = []
  return {
    set(v: T) {
      value = { v }
      waiting.splice(0).forEach((w) => w(v))
    },
    clear() {
      value = null
    },
    now: () => value?.v ?? null,
    get: (): Promise<T> => (value ? Promise.resolve(value.v) : new Promise((r) => waiting.push(r))),
  }
}

// Which Discogs fields hold play counts, once they're known (Shell sets them)
const known = latch<PlayFields>()
export const setPlayFields = (ids: PlayFields | null) => (ids ? known.set(ids) : known.clear())
export const knownPlayFields = known.now
// Waits a little for them, or gives up with null
export const awaitPlayFields = (ms: number): Promise<PlayFields | null> =>
  Promise.race([known.get(), new Promise<null>((r) => setTimeout(() => r(null), ms))])

// New Play Count and Last Played values after one more play
export function nextPlayValues(item: Pick<LibraryItem, 'fields'>, ids: PlayFields, now: number): Record<number, string> {
  const out: Record<number, string> = {}
  if (ids.count !== undefined) out[ids.count] = String((parseInt(item.fields[ids.count] ?? '', 10) || 0) + 1)
  if (ids.last !== undefined) out[ids.last] = localDate(now)
  return out
}

const DAY = 24 * 60 * 60 * 1000
const parseDay = (s?: string) => {
  const t = s ? Date.parse(`${s.slice(0, 10)}T12:00`) : NaN
  return Number.isNaN(t) ? undefined : t
}

export type Listening = { item: LibraryItem; count: number; last?: number }

// More than this many at once between two refreshes reads as someone fixing the count, not listening
const MOST_NOTICED = 3

// Plays logged outside Platter (on Discogs, or in another app), found when a refresh brings back a
// higher play count than this device had. Platter's own changes are already in its copy of the
// collection, so they never show up here, and neither does a record that's new to it. A play needs a
// Last Played date from after the previous refresh, so an imported history isn't taken for listening.
// Each gets an id from the record and the count it reached, so two devices noticing the same play
// make the same one.
export function noticedPlays(
  before: Pick<LibraryItem, 'instanceId' | 'fields'>[],
  after: Pick<LibraryItem, 'instanceId' | 'releaseId' | 'fields'>[],
  plays: Pick<Play, 'instanceId' | 'uid' | 'at' | 'sides' | 'noticed'>[],
  ids: PlayFields,
  since: number, // when the previous refresh was
  now = Date.now(),
): Play[] {
  const countId = ids.count
  if (countId === undefined) return []
  const old = new Map(before.map((i) => [i.instanceId, i]))
  const logged = new Map<number, number>()
  for (const p of wholePlays(plays)) logged.set(p.instanceId, (logged.get(p.instanceId) ?? 0) + 1)
  const uids = new Set(plays.map((p) => p.uid))
  const out: Play[] = []
  for (const item of after) {
    const was = old.get(item.instanceId)
    const raw = item.fields[countId]?.trim()
    if (!was || !raw || !/^\d+$/.test(raw)) continue
    const count = Number(raw)
    const from = Math.max(parseInt(was.fields[countId] ?? '', 10) || 0, logged.get(item.instanceId) ?? 0)
    const extra = count - from
    if (extra <= 0 || extra > MOST_NOTICED) continue
    let at = now
    if (ids.last !== undefined) {
      const day = parseDay(item.fields[ids.last])
      const lastBefore = parseDay(was.fields[ids.last]) ?? 0
      // a day either side of the refresh, for time zones
      if (day === undefined || day < lastBefore || day < since - DAY) continue
      at = Math.min(day, now)
    }
    for (let n = from + 1; n <= count; n++) {
      const uid = `seen:${item.instanceId}:${n}`
      if (uids.has(uid)) continue
      // a minute apart, in the order they were counted
      out.push({ instanceId: item.instanceId, releaseId: item.releaseId, at: at - (count - n) * 60_000, before: {}, uid, noticed: true })
    }
  }
  return out
}

// Play counts and last-played dates, from the Discogs fields and the local log.
// The fields can include plays logged elsewhere, so the larger count wins.
export function listening(items: LibraryItem[], plays: Play[], ids: PlayFields): Listening[] {
  const local = new Map<number, { n: number; last: number }>()
  const counted = new Set(wholePlays(plays))
  for (const p of plays) {
    const l = local.get(p.instanceId) ?? { n: 0, last: 0 }
    local.set(p.instanceId, { n: l.n + (counted.has(p) ? 1 : 0), last: Math.max(l.last, p.at) })
  }
  return items.map((item) => {
    const l = local.get(item.instanceId)
    const fieldCount = ids.count !== undefined ? parseInt(item.fields[ids.count] ?? '', 10) || 0 : 0
    const fieldLast = ids.last !== undefined ? parseDay(item.fields[ids.last]) : undefined
    const last = Math.max(fieldLast ?? 0, l?.last ?? 0) || undefined
    return { item, count: Math.max(fieldCount, l?.n ?? 0), last }
  })
}

export function listeningStats(rows: Listening[], now = Date.now()) {
  const played = rows.filter((r) => r.count > 0 || r.last)
  return {
    mostPlayed: played.filter((r) => r.count > 0).sort((a, b) => b.count - a.count || (b.last ?? 0) - (a.last ?? 0)),
    recent: played.filter((r) => r.last).sort((a, b) => b.last! - a.last!),
    // played before, but not in the last year; longest-forgotten first
    dusty: played.filter((r) => r.last && now - r.last > 365 * DAY).sort((a, b) => a.last! - b.last!),
    never: rows.filter((r) => !r.count && !r.last),
  }
}

// ---- side effects ----

export type ListenBrainzSettings = { token: string; user: string; enabled: boolean }
export const LISTENBRAINZ_KEY = 'listenbrainz'
// expired: Last.fm stopped taking the session, so it needs connecting again
export type LastfmSettings = { session: string; user: string; enabled: boolean; expired?: boolean }
export const LASTFM_SETTING = 'lastfm'
const sendsTo = (s: { enabled: boolean; expired?: boolean } | undefined) => Boolean(s?.enabled && !s.expired)

// How many plays this one adds to the others of its record
const addedBy = (play: Play, others: Play[]) => wholePlays([...others, play]).length - wholePlays(others).length

// Logs a play here and adds to the Discogs fields, which are sent after (see unsent.ts). If Discogs says
// no, the play goes too.
export async function logPlay(item: LibraryItem, ids: PlayFields, now = Date.now(), sides?: PlayedSides) {
  const [lb, fm] = await Promise.all([getSetting<ListenBrainzSettings>(LISTENBRAINZ_KEY), getSetting<LastfmSettings>(LASTFM_SETTING)])
  const uid = newUid()
  const play: Play = {
    instanceId: item.instanceId,
    releaseId: item.releaseId,
    at: now,
    before: {},
    scrobble: sendsTo(lb) ? 'pending' : undefined,
    lastfm: sendsTo(fm) ? 'pending' : undefined,
    device: deviceId(),
    uid,
    ...sides,
  }
  await db.transaction('rw', db.collection, db.plays, db.unsent, async () => {
    // a housemate's record: the play is yours, and their collection isn't touched
    if (!item.owner) {
      // as it is now, in case the page showing it is a moment behind
      const { fields } = (await db.collection.get(item.instanceId)) ?? item
      play.before = {
        count: ids.count !== undefined ? fields[ids.count] : undefined,
        last: ids.last !== undefined ? fields[ids.last] : undefined,
      }
      // another side of the play already counted only moves the date
      const counts = addedBy(play, await db.plays.where('instanceId').equals(item.instanceId).toArray()) > 0
      const values = nextPlayValues({ fields }, counts ? ids : { last: ids.last }, now)
      if (counts && ids.count !== undefined) await editCopy(item.instanceId, { fields: { [ids.count]: values[ids.count] } }, uid)
      if (ids.last !== undefined) await editCopy(item.instanceId, { fields: { [ids.last]: values[ids.last] } }, uid)
    }
    play.id = await db.plays.add(play)
  })
  return play
}

// The play count on Discogs has the last word. Where it's lower than the plays logged here
// (turned down on a record page, or on Discogs itself), plays go so the two agree: noticed ones first,
// since a play logged on another device can arrive after this one noticed it, then the newest, and any
// with a note last. An empty count is left alone: the field may have been added after those plays.
// Plays logged after this device last synced the collection are left alone: with cloud sync they can
// come from another device before the count on Discogs reaches here.
export async function trimPlays(
  items: Pick<LibraryItem, 'instanceId' | 'fields'>[],
  ids: PlayFields,
  syncedAt = Infinity,
): Promise<number> {
  if (ids.count === undefined) return 0
  const limit = new Map<number, number>()
  for (const i of items) {
    const raw = i.fields[ids.count]?.trim()
    if (raw && /^\d+$/.test(raw)) limit.set(i.instanceId, Number(raw))
  }
  const each = new Map<number, Play[]>()
  for (const p of await db.plays.orderBy('at').toArray()) {
    if (p.at >= syncedAt) break
    if (!limit.has(p.instanceId)) continue
    each.set(p.instanceId, [...(each.get(p.instanceId) ?? []), p])
  }
  const extra: number[] = []
  for (const [instanceId, list] of each) {
    const most = limit.get(instanceId)!
    const newest = [...list].reverse()
    const plain = newest.filter((p) => !p.note)
    const left = [...plain.filter((p) => p.noticed), ...plain.filter((p) => !p.noticed), ...newest.filter((p) => p.note)]
    while (wholePlays(left).length > most) extra.push(left.shift()!.id!)
  }
  if (extra.length) await db.plays.bulkDelete(extra)
  return extra.length
}

// Takes the play back off the fields and forgets it. Plays of the same record logged after it stay.
export async function undoPlay(play: Play, ids: PlayFields) {
  await db.transaction('rw', db.collection, db.plays, db.unsent, async () => {
    // as saved, since undoing the play before this one changes what it goes back to
    const saved = play.id !== undefined ? await db.plays.get(play.id) : undefined
    if (!saved) return // Discogs turned it down, or it was undone already
    const item = await db.collection.get(play.instanceId)
    const others = (await db.plays.where('instanceId').equals(play.instanceId).sortBy('at')).filter((p) => p.id !== play.id)
    const later = others.find((p) => p.at > play.at && !p.noticed)
    const counted = addedBy(play, others)
    if (item) {
      const values: Record<number, string> = {}
      if (ids.count !== undefined && counted) {
        const left = Number(item.fields[ids.count]) - counted
        // back to what was there, unless the count was turned down since and that's higher
        values[ids.count] = left > 0 ? String(left) : Number(saved.before.count) > 0 ? '' : (saved.before.count ?? '')
      }
      // a date changed since is left alone
      if (ids.last !== undefined && !later && item.fields[ids.last] === localDate(saved.at)) {
        const previous = others.findLast((p) => p.at < play.at)
        values[ids.last] = saved.before.last ?? (previous ? localDate(previous.at) : '')
      }
      await editCopy(item.instanceId, { fields: values })
    }
    if (later) await db.plays.update(later.id!, { before: saved.before })
    await db.plays.delete(play.id!)
  })
}

export async function notePlay(play: Play, note: string) {
  await db.plays.update(play.id!, { note: note.trim() || undefined })
}

// Sends plays waiting for ListenBrainz and Last.fm. Recent ones wait a little, in case they get
// undone. A service that fails is left for next time, without holding up the other.
const SETTLE = 20_000
// one run at a time, or two would send the same plays
let flushing: Promise<void> = Promise.resolve()
export const flushScrobbles = (client: DiscogsClient, now?: number) => {
  const next = flushing.catch(() => {}).then(() => oneTabAtATime('platter-scrobbles', () => flush(client, now)))
  flushing = next
  return next
}

async function flush(client: DiscogsClient, now = Date.now()) {
  const [lb, fm] = await Promise.all([getSetting<ListenBrainzSettings>(LISTENBRAINZ_KEY), getSetting<LastfmSettings>(LASTFM_SETTING)])
  const services = [
    { mark: 'scrobble' as const, on: sendsTo(lb), send: (listens: Listen[]) => submitListens(lb!.token, listens) },
    { mark: 'lastfm' as const, on: sendsTo(fm), send: (listens: Listen[]) => scrobbleLastfm(fm!.session, listens) },
  ]
  const waitingFor = (p: Play) => services.filter((s) => s.on && p[s.mark] === 'pending')
  // with cloud sync, plays from other devices are theirs to send
  const mine = (await db.plays.toArray()).filter((p) => now - p.at >= SETTLE && (!p.device || p.device === deviceId()))
  for (const p of mine) {
    if (!waitingFor(p).length) continue
    let release
    try {
      release = await getRelease(client, p.releaseId)
    } catch (e) {
      if (!isGone(e)) throw e
      // there's no tracklist to send, now or later
      await db.plays.update(p.id!, Object.fromEntries(services.filter((s) => p[s.mark] === 'pending').map((s) => [s.mark, undefined])))
      continue
    }
    rememberLength(release)
    const listens = listensFor(release, p.at, p.sides)
    for (const service of waitingFor(p)) {
      try {
        await service.send(listens)
        await db.plays.update(p.id!, { [service.mark]: 'done' })
      } catch (e) {
        service.on = false
        if (e instanceof LastfmError && e.code === INVALID_SESSION) await setSetting(LASTFM_SETTING, { ...fm!, expired: true })
      }
    }
  }
}

export function scheduleScrobbles(client: DiscogsClient) {
  setTimeout(() => flushScrobbles(client).catch(() => {}), SETTLE + 1000)
}

// Something to put on: any record can come up, but ones not played in a while (or ever) come
// up more often than ones played this week, and an album's anniversary makes it likelier still. Ones already offered this time are skipped while
// there are others left.
export function pickToPlay(rows: Listening[], offered: Set<number>, rand = Math.random, now = Date.now()) {
  const fresh = rows.filter((r) => !offered.has(r.item.instanceId))
  const pool = fresh.length ? fresh : rows
  const weight = (r: Listening) => {
    if (turning(r.item, now)) return 8 // its anniversary is this week
    if (!r.last) return r.count ? 2 : 4
    const days = Math.max(0, (now - r.last) / DAY)
    return 0.25 + Math.min(days, 365) / 90
  }
  const total = pool.reduce((n, r) => n + weight(r), 0)
  let at = rand() * total
  for (const r of pool) {
    at -= weight(r)
    if (at < 0) return r
  }
  return pool.at(-1)
}
