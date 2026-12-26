import { DiscogsError, type DiscogsClient } from '../api/discogs/client'
import { savedRelease } from '../api/discogs/endpoints'
import type { Credit as ApiCredit, Release, Track } from '../api/discogs/types'
import { db } from '../db/db'
import { cleanArtist, cleanLabel } from './format'
import { fold, joinArtists } from './library'
import { isTrack } from './sides'

// What's on each record in the collection: its songs, who made them, and the companies behind it, so
// Collection can be searched by any of them. A collection from Discogs has none of this, so each release
// is looked up once in the background. It's CC0 and hardly changes, so it's kept for half a year.

export type Credit = { role: string; name: string; as?: string } // as: another way the name is written
export type Song = { title: string; by?: string; credits: Credit[] }
export type Contents = { releaseId: number; songs: Song[]; credits: Credit[]; codes: string[]; at: number }

const KEEP = 180 * 24 * 60 * 60 * 1000

export const songsOf = (tracks: Track[] = []): Track[] => tracks.filter(isTrack).flatMap((t) => [t, ...(t.sub_tracks ?? [])])

export function creditOf(c: ApiCredit): Credit {
  const name = cleanArtist(c.name)
  const as = c.anv && cleanArtist(c.anv)
  return { role: c.role, name, ...(as && as !== name && { as }) }
}

// Everyone and everything credited on the release as a whole
export const creditsOf = (r: Pick<Release, 'extraartists' | 'companies'>): Credit[] => [
  ...(r.extraartists ?? []).map(creditOf),
  ...(r.companies ?? []).map((c) => ({ role: c.entity_type_name, name: cleanLabel(c.name) })),
]

export const compact = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '')

export function contentsOf(r: Release, now = Date.now()): Contents {
  return {
    releaseId: r.id,
    songs: songsOf(r.tracklist).map((t) => ({
      title: t.title,
      ...(t.artists?.length && { by: joinArtists(t.artists) }),
      credits: (t.extraartists ?? []).map(creditOf),
    })),
    credits: [
      ...creditsOf(r),
      ...(r.labels ?? []).map((l) => ({ role: 'Label', name: cleanLabel(l.name) })),
      ...(r.series ?? []).map((s) => ({ role: 'Series', name: cleanLabel(s.name) })),
      ...(r.country ? [{ role: 'Country', name: r.country }] : []),
    ],
    codes: [...new Set((r.identifiers ?? []).map((i) => compact(i.value)))],
    at: now,
  }
}

export const rememberContents = (r: Release) => db.contents.put(contentsOf(r))

// Releases in the collection, or a housemate's, that haven't been looked up or not for a long time. Ones
// already on this device from opening their page are read from there.
export async function staleContents(now = Date.now()): Promise<{ id: number; upkeep: boolean }[]> {
  const [mine, theirs, known] = await Promise.all([db.collection.toArray(), db.housemates.toArray(), db.contents.toArray()])
  const at = new Map(known.map((c) => [c.releaseId, c.at]))
  const due: { id: number; upkeep: boolean }[] = []
  for (const id of new Set([...mine, ...theirs].map((i) => i.releaseId))) {
    const last = at.get(id)
    if (last !== undefined && now - last < KEEP) continue
    const saved = await savedRelease(id)
    if (saved) await rememberContents(saved)
    else due.push({ id, upkeep: last !== undefined })
  }
  return due.sort((a, b) => Number(a.upkeep) - Number(b.upkeep))
}

export async function fetchContents(client: DiscogsClient, id: number) {
  try {
    // not cached as well: only what's kept here is needed
    await rememberContents(await client.get<Release>(`/releases/${id}`))
  } catch (e) {
    // a release that's gone has nothing to search; anything else is worth stopping for
    if (!(e instanceof DiscogsError && e.status === 404)) throw e
    await db.contents.put({ releaseId: id, songs: [], credits: [], codes: [], at: Date.now() })
  }
}

// ---- searching ----

// Words are matched from their start here ("ann" isn't in "Joanna"), since there's a lot more text than
// a title and an artist
export const normal = (s: string) =>
  ` ${fold(s)
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()}`

type Line = { text: string; song?: boolean; note: (words: string[][]) => string }
const lines = new WeakMap<Contents, Line[]>()

const named = (c: Credit) => `${c.name} ${c.as ?? ''} ${c.role}`

// How people say it, and how Discogs writes the role
const SAID: Record<string, string> = {
  produced: 'producer',
  engineered: 'engineer',
  writer: 'written',
  wrote: 'written',
  songwriter: 'written',
  mixer: 'mixed',
  feat: 'featuring',
  ft: 'featuring',
}
const FILLER = new Set(['by', 'and'])

// Each word as the ways it can be found, any of which will do
function wordsIn(q: string): string[][] {
  const words = normal(q).split(' ').filter(Boolean)
  const telling = words.filter((w) => !FILLER.has(w))
  return (telling.length ? telling : words).map((w) => [` ${w}`, ...(SAID[w] ? [` ${SAID[w]}`] : [])])
}
const hasWord = (text: string, word: string[]) => word.some((w) => text.includes(w))

function linesOf(c: Contents): Line[] {
  let list = lines.get(c)
  if (!list) {
    // someone's roles go together, so "produced and mixed by" finds who did both
    const people = new Map<string, Credit[]>()
    for (const x of c.credits) people.set(x.name, [...(people.get(x.name) ?? []), x])
    list = [
      ...c.songs.map((s) => ({
        song: true,
        text: normal([s.title, s.by, ...s.credits.map(named)].join(' ')),
        // the song, and whoever on it was searched for
        note: (words: string[][]) => {
          const title = normal(s.title)
          const has = (text = '') => words.some((w) => hasWord(normal(text), w) && !hasWord(title, w))
          const who = has(s.by) ? s.by : s.credits.find((x) => has(named(x)))?.name
          return who ? `${s.title} · ${who}` : s.title
        },
      })),
      ...[...people].map(([name, all]) => ({
        text: normal(all.map(named).join(' ')),
        note: (words: string[][]) => {
          const roles = [...new Set(all.map((x) => x.role))]
          const asked = roles.filter((r) => words.some((w) => hasWord(normal(r), w)))
          return `${name} · ${(asked.length ? asked : roles).join(', ')}`
        },
      })),
    ]
    lines.set(c, list)
  }
  return list
}

// What on a record matches a search, such as "Starting From Zero · Michael McDonald", or nothing. One song
// or person has to have the words, apart from any in about, the record's own title and artist. With help
// from those, a credit needs its words whole, or "michael mc" finds Universal-MCA on a Michael Jackson record.
export function findInside(c: Contents, q: string, about: string): string | undefined {
  const words = wordsIn(q)
  if (!words.length) return
  const known = normal(about)
  const found = linesOf(c).filter((l) => {
    const here = words.filter((w) => hasWord(l.text, w))
    if (here.length === words.length) return true
    if (!here.length || !words.every((w) => here.includes(w) || hasWord(known, w))) return false
    return l.song || here.every((w) => w.some((x) => `${l.text} `.includes(`${x} `)))
  })
  if (found.length) {
    const notes = [...new Set(found.map((l) => l.note(words)))]
    return notes.length > 1 ? `${notes[0]} and ${notes.length - 1} more` : notes[0]
  }
  const code = compact(q)
  return code.length >= 5 ? c.codes.find((x) => x.includes(code))?.toUpperCase() : undefined
}
