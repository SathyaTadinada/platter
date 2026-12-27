import { DiscogsError, type DiscogsClient } from '../api/discogs/client'
import { savedRelease } from '../api/discogs/endpoints'
import type { Credit as ApiCredit, Release, Track } from '../api/discogs/types'
import { db } from '../db/db'
import { cleanArtist, cleanLabel } from './format'
import { fold, joinArtists, namesIn } from './library'
import { isTrack } from './sides'

// What's on each record in the collection: its songs, who made them, and the companies behind it, so
// Collection can be searched by any of them. A collection from Discogs has none of this, so each release
// is looked up once in the background. It's CC0 and hardly changes, so it's kept for half a year.

export type Credit = { role: string; name: string; as?: string } // as: another way the name is written
// page: theirs on Discogs, as "artist/123". Only a record's own page has it, it isn't kept.
export type Named = Credit & { page?: string }
export type Song = { title: string; by?: string; credits: Credit[] }
export type Contents = { releaseId: number; songs: Song[]; credits: Credit[]; codes: string[]; at: number }

const KEEP = 180 * 24 * 60 * 60 * 1000

export const songsOf = (tracks: Track[] = []): Track[] => tracks.filter(isTrack).flatMap((t) => [t, ...(t.sub_tracks ?? [])])

export function creditOf(c: ApiCredit): Credit {
  const name = cleanArtist(c.name)
  const as = c.anv && cleanArtist(c.anv)
  return { role: c.role, name, ...(as && as !== name && { as }) }
}

export const withPage = (c: ApiCredit): Named => ({ ...creditOf(c), page: c.id ? `artist/${c.id}` : undefined })

// Everyone and everything credited on the release as a whole
export const creditsOf = (r: Pick<Release, 'extraartists' | 'companies'>): Named[] => [
  ...(r.extraartists ?? []).map(withPage),
  ...(r.companies ?? []).map((c) => ({ role: c.entity_type_name, name: cleanLabel(c.name), page: c.id ? `label/${c.id}` : undefined })),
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
      ...creditsOf(r).map(({ page: _, ...c }) => c),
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

const ROLES = 2 // shown before "and N more"

type Line = { text: string; song?: boolean; names: string[]; note: (words: string[][]) => Note }
// more: how many roles were left out
type Note = { text: string; more?: number }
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
        names: [...(s.by ? namesIn(s.by) : []), ...s.credits.map((x) => x.name)],
        // the song, and whoever on it was searched for
        note: (words: string[][]) => {
          const title = normal(s.title)
          const has = (text = '') => words.some((w) => hasWord(normal(text), w) && !hasWord(title, w))
          const who = has(s.by) ? s.by : s.credits.find((x) => has(named(x)))?.name
          return { text: who ? `${s.title} · ${who}` : s.title }
        },
      })),
      ...[...people].map(([name, all]) => ({
        text: normal(all.map(named).join(' ')),
        names: [name],
        note: (words: string[][]) => {
          const said = (role: string) => words.some((w) => hasWord(normal(role), w))
          const asked = all.map((x) => x.role).filter(said)
          // without what's in brackets, unless that's what was searched for
          const short = (role: string) => {
            const bare = role.replace(/\s*\[[^\]]*\]/g, '').trim()
            return bare && (said(bare) || !said(role)) ? bare : role
          }
          const roles = [...new Set((asked.length ? asked : all.map((x) => x.role)).map(short))]
          // leaving out just one would save nothing
          const shown = roles.length > ROLES + 1 ? roles.slice(0, ROLES) : roles
          return { text: `${name} · ${shown.join(', ')}`, more: roles.length - shown.length }
        },
      })),
    ]
    lines.set(c, list)
  }
  return list
}

// Several matches show as the first and how many more; one alone, as how many roles were left out
function sum(notes: Note[]): string {
  const others = new Set(notes.map((n) => n.text)).size - 1
  const more = others || notes[0].more
  return more ? `${notes[0].text} and ${more} more` : notes[0].text
}

const everyone = new WeakMap<Contents, Set<string>>()
export function namesOn(c: Contents): Set<string> {
  let names = everyone.get(c)
  if (!names) everyone.set(c, (names = new Set(linesOf(c).flatMap((l) => l.names))))
  return names
}

// What someone did on a record, by their whole name: for all of it if they're credited there, else on which songs
export function findNamed(c: Contents, name: string): string | undefined {
  if (!namesOn(c).has(name)) return
  const theirs = linesOf(c).filter((l) => l.names.includes(name))
  const whole = theirs.filter((l) => !l.song)
  // the name is known, so nothing's asked for among the roles
  return sum((whole.length ? whole : theirs).map((l) => (l.song ? l.note(wordsIn(name)) : l.note([]))))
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
  if (found.length) return sum(found.map((l) => l.note(words)))
  const code = compact(q)
  return code.length >= 5 ? c.codes.find((x) => x.includes(code))?.toUpperCase() : undefined
}
