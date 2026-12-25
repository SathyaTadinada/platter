import type { Track } from '../api/discogs/types'
import type { Play } from './plays'

// Tracks that take up time on the record (not headings)
export const isTrack = (t: Track) => !t.type_ || t.type_ === 'track' || t.type_ === 'index'

// The side a track is on, from its position: "A2", "B", "1-C3", or "AA" (a single's flip side).
// CD and digital positions ("1", "1-4") have none.
export function sideOf(position = ''): string | undefined {
  return /^(?:\d+[-.])?([A-Z]|([A-Z])\2)(?=\d|\.|$)/.exec(position.trim())?.[1]
}

// The record's sides in order, when every track says which side it's on and there's more than one
export function sidesOf(tracklist: Track[] = []): string[] {
  const sides = tracklist.filter(isTrack).map((t) => sideOf(t.position))
  if (sides.some((s) => !s)) return []
  const unique = [...new Set(sides as string[])]
  return unique.length > 1 ? unique : []
}

// Whether it has sides to pick from. Until its tracklist is in, the format is a good guess.
export const hasSides = (format: string, tracklist?: Track[]) =>
  tracklist ? sidesOf(tracklist).length > 0 : /\b(Vinyl|Shellac|Cassette)\b/.test(format) && !/single sided/i.test(format)

// Pairs of sides, one per disc, for sets of two or more records
export function discsOf(sides: string[]): string[][] {
  if (sides.length < 4 || sides.length % 2) return []
  return sides.flatMap((s, i) => (i % 2 ? [] : [[s, sides[i + 1]]]))
}

// "side A", "sides A and B", "sides A, B, and C"
export function sidesLabel(sides: string[]): string {
  if (sides.length === 1) return `side ${sides[0]}`
  const last = sides.at(-1)
  return `sides ${sides.length === 2 ? `${sides[0]} and ${last}` : `${sides.slice(0, -1).join(', ')}, and ${last}`}`
}

const DAY = 24 * 60 * 60 * 1000

// Plays to count, given the log. Sides of a record logged one at a time are one play of it, until a side
// comes around again, the whole record is played, or a day has passed since the first. Only that first
// one is returned.
export function wholePlays<P extends Pick<Play, 'instanceId' | 'at' | 'sides' | 'noticed'>>(plays: P[]): P[] {
  const open = new Map<number, { at: number; sides: string[] }>()
  const more = new Set<P>()
  for (const p of [...plays].sort((a, b) => a.at - b.at)) {
    const started = open.get(p.instanceId)
    if (!p.sides) {
      // a noticed play's time is a guess, so it doesn't say what came between
      if (!p.noticed) open.delete(p.instanceId)
    } else if (started && p.at - started.at < DAY && !p.sides.some((s) => started.sides.includes(s))) {
      started.sides.push(...p.sides)
      more.add(p)
    } else open.set(p.instanceId, { at: p.at, sides: [...p.sides] })
  }
  return plays.filter((p) => !more.has(p))
}
