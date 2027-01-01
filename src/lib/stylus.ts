import { isGone, type DiscogsClient } from '../api/discogs/client'
import { getRelease } from '../api/discogs/endpoints'
import { parseDuration } from '../api/listenbrainz'
import type { Release, Track } from '../api/discogs/types'
import { CATALOG_MAX_AGE } from '../db/cache'
import { db, getSetting, setSetting } from '../db/db'
import { dueOf, type Due } from './due'
import type { Play } from './plays'
import { isTrack, sideOf, wholePlays } from './sides'
import type { StylusDays } from './cloudApi'
import { localDate } from './time'

// Hours on the stylus, from plays logged in Platter and each record's running time. A play
// counts the whole record, unless it was logged as some of its sides. Track lengths are CC0 under the Discogs API terms, so they're kept
// and checked monthly, like album years.

export type RecordLength = { releaseId: number; seconds: number; estimated: boolean; at: number }
// name: which one it is. price: what it cost, in currency.
type Details = { since?: number; name?: string; price?: number; currency?: string }
export type PastStylus = Details & { until: number }
export type StylusSettings = Details & { lifespan: number; past?: PastStylus[] } // lifespan in hours, past newest first

const DEFAULT_LIFESPAN = 1000
const KEY = 'stylus'
const FALLBACK = 40 * 60 // a typical LP, for a record with no tracklist at all
const TRACK = 4.5 * 60 // a typical track, when there's a tracklist without lengths

// The record's running time, or just the sides given. Tracks without a length get the average of
// the rest, or a typical length when none have one (common on vinyl releases).
export function recordSeconds(tracklist: Track[] = [], sides?: string[]): { seconds: number; estimated: boolean } {
  const tracks = tracklist.filter(isTrack)
  const known = tracks.map((t) => parseDuration(t.duration)).filter((n): n is number => n !== undefined)
  if (!tracks.length) return { seconds: FALLBACK, estimated: true }
  const average = known.length ? known.reduce((a, b) => a + b, 0) / known.length : TRACK
  const lengths = tracks.filter((t) => !sides || sides.includes(sideOf(t.position) ?? '')).map((t) => parseDuration(t.duration))
  return {
    seconds: Math.round(lengths.reduce<number>((a, b) => a + (b ?? average), 0)),
    estimated: lengths.some((l) => l === undefined),
  }
}

// How long a play ran, with a guess for a record nobody has timed
export const secondsOf = (p: Pick<Play, 'releaseId' | 'seconds'>, lengths: Map<number, Pick<RecordLength, 'seconds'>>) =>
  p.seconds ?? lengths.get(p.releaseId)?.seconds ?? FALLBACK

export function stylusUse(
  plays: Pick<Play, 'instanceId' | 'releaseId' | 'at' | 'sides' | 'seconds' | 'noticed'>[],
  lengths: Map<number, Pick<RecordLength, 'seconds' | 'estimated'>>,
  since = 0,
  until = Infinity,
) {
  let seconds = 0
  let estimated = false
  const counted = plays.filter((p) => p.at >= since && p.at < until)
  for (const p of counted) {
    const l = lengths.get(p.releaseId)
    seconds += secondsOf(p, lengths)
    estimated ||= p.seconds === undefined && (!l || l.estimated)
  }
  return { hours: seconds / 3600, plays: wholePlays(counted).length, estimated }
}

// The same by day, for sharing a stylus with your household
export function stylusDays(plays: Parameters<typeof stylusUse>[0], lengths: Parameters<typeof stylusUse>[1]): StylusDays {
  const days: StylusDays = {}
  const day = (p: { at: number }) => (days[localDate(p.at)] ??= [0, 0])
  for (const p of plays) day(p)[0] += Math.round(secondsOf(p, lengths))
  for (const p of wholePlays(plays)) day(p)[1]++
  return days
}

export function daysUse(days: StylusDays, since = 0, until?: number) {
  const from = localDate(since)
  const to = until === undefined ? undefined : localDate(until)
  const counted = Object.entries(days).flatMap(([day, use]) => (day >= from && (!to || day < to) ? [use] : []))
  return { hours: counted.reduce((sum, [s]) => sum + s, 0) / 3600, plays: counted.reduce((sum, [, n]) => sum + n, 0) }
}

export async function stylusSettings(): Promise<StylusSettings> {
  return { lifespan: DEFAULT_LIFESPAN, ...(await getSetting<StylusSettings>(KEY)) }
}

// A new one fitted: the old one goes in the past, with the hours it got to
// (unless it only went on today, when there's nothing to keep)
export function fitNew(s: StylusSettings, at: number): StylusSettings {
  if (s.since === at) return s
  const { past = [], lifespan, ...old } = s
  return { since: at, lifespan, past: [{ ...old, until: at }, ...past] }
}

// What an hour cost. Not until there's been one, or it's more than the stylus did.
export const perHour = (price: number | undefined, hours: number) => (price && hours >= 1 ? price / hours : undefined)

export const saveStylusSettings = (s: StylusSettings) => setSetting(KEY, s)

// Played records without a length from the last month
export async function staleLengths(now = Date.now()): Promise<Due[]> {
  const at = new Map((await db.lengths.toArray()).map((l) => [l.releaseId, l.at]))
  const played = (await db.plays.toArray()).map((p) => p.releaseId)
  return dueOf(played, at, CATALOG_MAX_AGE, now)
}

export async function rememberLength(r: Pick<Release, 'id' | 'tracklist'>, now = Date.now()) {
  await db.lengths.put({ releaseId: r.id, ...recordSeconds(r.tracklist), at: now })
}

export async function fetchLength(client: DiscogsClient, releaseId: number) {
  try {
    await rememberLength(await getRelease(client, releaseId))
  } catch (e) {
    // a release that's gone gets the usual guess; anything else is worth stopping for
    if (!isGone(e)) throw e
    await rememberLength({ id: releaseId })
  }
}
