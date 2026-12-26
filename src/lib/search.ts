import type { SearchParams, SearchResult } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { compact, normal } from './contents'
import type { RecentSearch } from './recent'

// Searches of Discogs, as they're kept in a results page's address

// Everything Advanced search asks for, in the order it's asked. Discogs' label search covers companies
// too (where it was pressed or mastered), and its credit search covers anyone on the release or a song.
export const DETAILS = ['track', 'credit', 'label', 'year', 'country', 'format', 'genre', 'style'] as const
export type Detail = (typeof DETAILS)[number]

export const FORMATS = ['Vinyl', 'LP', '12"', '10"', '7"', 'CD', 'Cassette', 'Box Set', 'Shellac', 'File']
export const GENRES = [
  'Blues',
  'Brass & Military',
  "Children's",
  'Classical',
  'Electronic',
  'Folk, World, & Country',
  'Funk / Soul',
  'Hip Hop',
  'Jazz',
  'Latin',
  'Non-Music',
  'Pop',
  'Reggae',
  'Rock',
  'Stage & Screen',
]

// Discogs only knows countries by its own names, and only finds the exact one
const COUNTRIES: Record<string, string> = {
  usa: 'US',
  'u.s.': 'US',
  'u.s.a.': 'US',
  'united states': 'US',
  america: 'US',
  'u.k.': 'UK',
  'united kingdom': 'UK',
  'great britain': 'UK',
  england: 'UK',
  holland: 'Netherlands',
  'the netherlands': 'Netherlands',
}

// "1970s", "1970 to 1979", and "1970–1979" are all the range Discogs writes as 1970-1979
export function yearOrRange(text: string): string {
  const decade = /^\s*(\d{3})0s\s*$/i.exec(text)
  if (decade) return `${decade[1]}0-${decade[1]}9`
  return text.trim().replace(/^(\d{4})\s*(?:-|–|—|to)\s*(\d{4})$/, '$1-$2')
}

const asDiscogs = (k: Detail, v: string) => (k === 'year' ? yearOrRange(v) : k === 'country' ? (COUNTRIES[v.toLowerCase()] ?? v) : v)

// What to ask Discogs. A second search, when there is one, adds records the first can't find.
export function searchesFor(p: URLSearchParams): SearchParams[] {
  const get = (k: string) => p.get(k)?.trim() || undefined
  if (get('catno')) return [{ catno: get('catno') }]
  const [artist, title] = [get('artist'), get('title')]
  const details = DETAILS.flatMap((k) => (get(k) ? [[k, asDiscogs(k, get(k)!)]] : []))
  // The title goes to Discogs' general search rather than its title-only one, which needs every word
  // as written ("maad" never finds "M.A.A.D") and leaves out albums titled otherwise, like XXIVK Magic
  // for "24k magic". The general one also ranks the likelier records first.
  const first: SearchParams = { artist, q: [get('q'), title].filter(Boolean).join(' ') || undefined, ...Object.fromEntries(details) }
  // The artist is only ever the record's own there, so a song of theirs on a soundtrack or someone
  // else's album takes a search of its own
  return artist && title && !details.length && !get('q') ? [first, { track: title, credit: artist }] : [first]
}

// Whether your own records can be searched the same way. Discogs' details (songs, credits, countries, and
// so on) are only for Discogs to match.
export const searchesOwn = (p: URLSearchParams) => !p.get('barcode') && !DETAILS.some((k) => p.get(k)?.trim())

// Your own records that match a search. Discogs gives its results 50 at a time and can have hundreds for
// an artist, so the pressing you own may be on none of the pages loaded.
export function ownMatches(p: URLSearchParams, items: LibraryItem[]): LibraryItem[] {
  if (!searchesOwn(p)) return []
  const get = (k: string) => p.get(k)?.trim() ?? ''
  const catno = compact(get('catno'))
  if (get('catno')) return catno ? items.filter((i) => compact(i.catno ?? '').startsWith(catno)) : []
  const asked = (['artist', 'title', 'q'] as const).filter(get).map((k) => ({ k, words: normal(get(k)).split(' ').filter(Boolean) }))
  if (!asked.length || asked.some((a) => !a.words.length)) return []
  return items.filter((i) =>
    asked.every(({ k, words }) => {
      const text = normal(k === 'q' ? [i.artist, i.title, i.label, i.catno].join(' ') : i[k])
      return words.every((w) => text.includes(` ${w}`))
    }),
  )
}

// One of your records as Discogs would list it, until the page it's on is loaded
export const asResult = (i: LibraryItem, country?: string): SearchResult => ({
  id: i.releaseId,
  type: 'release',
  title: `${i.artist} - ${i.title}`,
  year: i.year ? String(i.year) : undefined,
  country,
  format: [...i.formatNames, ...i.formatTags],
  label: i.label ? [i.label] : undefined,
  catno: i.catno,
  master_id: i.masterId || undefined,
  thumb: i.thumb,
  cover_image: i.cover,
  uri: `/release/${i.releaseId}`,
  genre: i.genres,
  style: i.styles,
})

export const kindOf = (p: URLSearchParams): RecentSearch['kind'] =>
  p.get('barcode') ? 'barcode' : p.get('catno') ? 'catno' : DETAILS.some((k) => p.get(k)) ? 'advanced' : p.get('q') ? 'any' : 'title'
