import type { CollectionField, CollectionItem, Folder, Release, SearchResult, WantItem as ApiWant } from '../api/discogs/types'
import type { LibraryItem, WantItem } from '../db/db'
import { ALL_MEDIA, cleanArtist, cleanLabel, describeFormats, realImage, splitTitle } from './format'
import { fieldFor, matchFields } from './fields'
import { loanName } from './loans'
import { formatDay } from './time'
import { parseMoney, PRICE_RANGES, rangeLabel, valueBracket } from './value'
import { readPref, writePref } from './prefs'

// what the Format filter offers; "All Media" isn't a format (see format.ts)
const formatNames = (formats: { name: string }[] = []) => [...new Set(formats.map((f) => f.name))].filter((n) => n !== ALL_MEDIA)
// "LP", "Album", "Reissue", and so on, for the Format details filter
const formatTags = (formats: { descriptions?: string[] }[] = []) => [...new Set(formats.flatMap((f) => f.descriptions ?? []))]
// Discogs writes "none" for a release without one
const catnoOf = (catno?: string) => (catno && catno !== 'none' ? catno : undefined)

// ---- building items ----

// Discogs gives each artist a joiner for the next one: "&", "feat.", or plain ","
export function joiner(join?: string): string {
  const j = join?.trim()
  if (!j || j === ',') return ', '
  return /^[,;/]$/.test(j) ? `${j} ` : ` ${j} `
}

export const joinArtists = (artists: { name: string; join?: string }[]) =>
  artists.map((a, i) => cleanArtist(a.name) + (i < artists.length - 1 ? joiner(a.join) : '')).join('')

export function toLibraryItem(x: CollectionItem): LibraryItem {
  const b = x.basic_information
  const fields: Record<number, string> = {}
  for (const n of x.notes ?? []) if (n.value) fields[n.field_id] = n.value
  return {
    instanceId: x.instance_id,
    releaseId: x.id,
    masterId: b.master_id,
    folderId: x.folder_id,
    title: b.title,
    artist: joinArtists(b.artists),
    year: b.year || 0,
    thumb: realImage(b.thumb),
    cover: realImage(b.cover_image),
    label: b.labels[0] && cleanLabel(b.labels[0].name),
    catno: catnoOf(b.labels[0]?.catno),
    format: describeFormats(b.formats) ?? '',
    formatNames: formatNames(b.formats),
    formatTags: formatTags(b.formats),
    genres: b.genres ?? [],
    styles: b.styles ?? [],
    dateAdded: x.date_added,
    rating: x.rating,
    fields,
  }
}

export function wantFromApi(w: ApiWant): WantItem {
  const b = w.basic_information
  return {
    releaseId: w.id,
    masterId: b.master_id,
    title: b.title,
    artist: joinArtists(b.artists),
    thumb: realImage(b.thumb),
    cover: realImage(b.cover_image),
    year: b.year || undefined,
    format: describeFormats(b.formats),
    dateAdded: w.date_added,
  }
}

export function wantFromRelease(r: Release, now = new Date()): WantItem {
  return {
    releaseId: r.id,
    masterId: r.master_id ?? 0,
    title: r.title,
    artist: joinArtists(r.artists),
    thumb: realImage(r.images?.[0]?.uri150 ?? r.thumb),
    cover: realImage(r.images?.[0]?.uri),
    year: r.year || undefined,
    format: describeFormats(r.formats),
    dateAdded: now.toISOString(),
  }
}

// After adding from a release page, so the library shows it right away
export function itemFromRelease(r: Release, instanceId: number, folderId: number, now = new Date()): LibraryItem {
  const label = r.labels?.[0]
  return {
    instanceId,
    releaseId: r.id,
    masterId: r.master_id ?? 0,
    folderId,
    title: r.title,
    artist: joinArtists(r.artists),
    year: r.year || 0,
    thumb: realImage(r.images?.[0]?.uri150 ?? r.thumb),
    cover: realImage(r.images?.[0]?.uri),
    label: label && cleanLabel(label.name),
    catno: catnoOf(label?.catno),
    format: describeFormats(r.formats) ?? '',
    formatNames: formatNames(r.formats),
    formatTags: formatTags(r.formats),
    genres: r.genres ?? [],
    styles: r.styles ?? [],
    dateAdded: now.toISOString(),
    rating: 0,
    fields: {},
  }
}

// After adding from search, so the library shows it right away
export function itemFromSearch(r: SearchResult, instanceId: number, folderId: number, now = new Date()): LibraryItem {
  const { artist, title } = splitTitle(r.title)
  const formats = r.formats ?? []
  return {
    instanceId,
    releaseId: r.id,
    masterId: r.master_id ?? 0,
    folderId,
    title,
    artist,
    year: Number(r.year) || 0,
    thumb: realImage(r.thumb),
    cover: realImage(r.cover_image),
    label: r.label?.[0] && cleanLabel(r.label[0]),
    catno: catnoOf(r.catno),
    format: describeFormats(formats, r.format) ?? '',
    formatNames: formatNames(formats),
    formatTags: formatTags(formats),
    genres: (r as { genre?: string[] }).genre ?? [],
    styles: (r as { style?: string[] }).style ?? [],
    dateAdded: now.toISOString(),
    rating: 0,
    fields: {},
  }
}

// ---- query ----

export type SortKey = 'added' | 'artist' | 'title' | 'year' | 'rating' | 'value' | 'paid' | 'plays' | 'played' | 'location'

// Each sort starts in the direction people usually want; picking it again reverses it.
// order: what the first and the reversed direction are called.
export const SORTS: { key: SortKey; label: string; order: [string, string] }[] = [
  { key: 'added', label: 'Added', order: ['Newest first', 'Oldest first'] },
  { key: 'artist', label: 'Artist', order: ['A to Z', 'Z to A'] },
  { key: 'title', label: 'Title', order: ['A to Z', 'Z to A'] },
  { key: 'year', label: 'Release year', order: ['Newest first', 'Oldest first'] },
  { key: 'rating', label: 'Rating', order: ['Highest first', 'Lowest first'] },
  { key: 'value', label: 'Value', order: ['Highest first', 'Lowest first'] },
  { key: 'paid', label: 'Paid', order: ['Highest first', 'Lowest first'] },
  { key: 'plays', label: 'Plays', order: ['Most first', 'Fewest first'] },
  { key: 'played', label: 'Last played', order: ['Most recent first', 'Least recent first'] },
  { key: 'location', label: 'Location', order: ['A to Z', 'Z to A'] },
]

// Whether a sort's first direction runs from high to low (newest, highest, most)
export const DESCENDING: Record<SortKey, boolean> = {
  added: true,
  artist: false,
  title: false,
  year: true,
  rating: true,
  value: true,
  paid: true,
  plays: true,
  played: true,
  location: false,
}

export type Filters = {
  folder?: number
  format?: string
  tag?: string
  genre?: string
  style?: string
  decade?: number
  rating?: number // minimum stars
  fields: Record<number, string>
}

// whose: one person's records, by username, when a household shares them. Everyone's without it.
// exact: q is someone's whole name, from a link on a record, with their page on Discogs ("artist/123") when known
export type LibraryQuery = { q: string; exact?: string; sort: SortKey; reversed: boolean; filters: Filters; whose?: string }

// the filters with one value each, as opposed to custom fields
const FILTER_KEYS = ['folder', 'format', 'tag', 'genre', 'style', 'decade', 'rating'] as const

// A sort as one string, for the URL and the saved choice: "artist", or "artist-rev" reversed.
// "added-old" and "year-old" are how the reversed ones were saved before.
export const sortParam = (sort: SortKey, reversed: boolean) => (reversed ? `${sort}-rev` : sort)

export function parseSort(v: string | null): { sort: SortKey; reversed: boolean } | null {
  if (!v) return null
  const m = /^([a-z]+)(-rev|-old)?$/.exec(v)
  const sort = SORTS.find((s) => s.key === m?.[1])?.key
  return sort ? { sort, reversed: Boolean(m![2]) } : null
}

// The sort picked last time is the default, so it sticks without living in the URL
const SORT_KEY = 'platter.sort'

const savedSort = () => parseSort(readPref(SORT_KEY)) ?? { sort: 'added' as SortKey, reversed: false }
export const saveSort = (sort: SortKey, reversed: boolean) => writePref(SORT_KEY, sortParam(sort, reversed))

// So does whose records show
const WHOSE_KEY = 'platter.whose'
const savedWhose = () => readPref(WHOSE_KEY) ?? ''
export const saveWhose = (whose = '') => writePref(WHOSE_KEY, whose)

export function parseQuery(search: string): LibraryQuery {
  const p = new URLSearchParams(search)
  const num = (k: string) => (p.get(k) ? Number(p.get(k)) : undefined)
  const fields: Record<number, string> = {}
  for (const [k, v] of p) if (k.startsWith('f.')) fields[Number(k.slice(2))] = v
  const { sort, reversed } = parseSort(p.get('sort')) ?? savedSort()
  return {
    q: p.get('q') ?? '',
    exact: p.get('exact') ?? undefined,
    whose: (p.get('whose') ?? savedWhose()) || undefined,
    sort,
    reversed,
    filters: {
      folder: num('folder'),
      format: p.get('format') ?? undefined,
      tag: p.get('tag') ?? undefined,
      genre: p.get('genre') ?? undefined,
      style: p.get('style') ?? undefined,
      decade: num('decade'),
      rating: num('rating'),
      fields,
    },
  }
}

export function serializeQuery(q: LibraryQuery): string {
  const p = new URLSearchParams()
  if (q.q) p.set('q', q.q)
  if (q.q && q.exact) p.set('exact', q.exact)
  const saved = savedSort()
  if (q.sort !== saved.sort || q.reversed !== saved.reversed) p.set('sort', sortParam(q.sort, q.reversed))
  if ((q.whose ?? '') !== savedWhose()) p.set('whose', q.whose ?? '')
  const f = q.filters
  for (const k of FILTER_KEYS) if (f[k] !== undefined && f[k] !== '') p.set(k, String(f[k]))
  for (const [id, v] of Object.entries(f.fields)) p.set(`f.${id}`, v)
  return p.toString()
}

export const activeFilterCount = (f: Filters) => FILTER_KEYS.filter((k) => f[k] !== undefined).length + Object.keys(f.fields).length

// ---- filtering ----

export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export const decadeOf = (year: number) => (year ? Math.floor(year / 10) * 10 : 0)

// When the music is from: the album's original year where known, else this pressing's
export const yearOf = (i: Pick<LibraryItem, 'year' | 'originalYear'>) => i.originalYear || i.year

// search text per item, worked out once per item object
const haystacks = new WeakMap<LibraryItem, string>()

function haystack(i: LibraryItem): string {
  let h = haystacks.get(i)
  if (h === undefined) {
    h = fold(
      [
        i.title,
        i.artist,
        i.label,
        i.catno,
        i.year || '',
        i.originalYear ?? '',
        i.format,
        ...i.genres,
        ...i.styles,
        ...Object.values(i.fields),
      ].join(' '),
    )
    haystacks.set(i, h)
  }
  return h
}

type FacetKey = keyof Omit<Filters, 'fields'> | `field:${number}`

function passes(i: LibraryItem, f: Filters, skip?: FacetKey): boolean {
  if (skip !== 'folder' && f.folder !== undefined && i.folderId !== f.folder) return false
  if (skip !== 'format' && f.format && !i.formatNames.includes(f.format)) return false
  if (skip !== 'tag' && f.tag && !i.formatTags.includes(f.tag)) return false
  if (skip !== 'genre' && f.genre && !i.genres.includes(f.genre)) return false
  if (skip !== 'style' && f.style && !i.styles.includes(f.style)) return false
  if (skip !== 'decade' && f.decade !== undefined && decadeOf(yearOf(i)) !== f.decade) return false
  if (skip !== 'rating' && f.rating && i.rating < f.rating) return false
  for (const [id, v] of Object.entries(f.fields)) {
    if (skip === `field:${id}`) continue
    const value = i.fields[Number(id)] ?? ''
    const range = priceRange(v)
    if (range ? !inRange(parseMoney(value), range) : loanName(value) !== v) return false
  }
  return true
}

export function matchesText(i: LibraryItem, words: string[]): boolean {
  if (!words.length) return true
  const h = haystack(i)
  return words.every((w) => h.includes(w))
}

export const wordsOf = (q: string) => fold(q).split(/\s+/).filter(Boolean)

// Everyone in a line like "Metro Boomin & Swae Lee, Offset", along with every run of them, since some
// names have a joiner of their own ("Simon & Garfunkel")
const JOINER = /\s*[,;/+]\s*|\s+(?:&|and|x|with|vs\.?|feat\.?|ft\.?|featuring|presents)\s+/gi
export function namesIn(line: string): string[] {
  const joins = [...line.matchAll(JOINER)]
  const starts = [0, ...joins.map((m) => m.index + m[0].length)]
  const ends = [...joins.map((m) => m.index), line.length]
  return starts.flatMap((from, i) => ends.slice(i).map((to) => line.slice(from, to)))
}

const bys = new WeakMap<LibraryItem, Set<string>>()
// Who a record is by, and its label
export function namesOf(i: LibraryItem): Set<string> {
  let names = bys.get(i)
  if (!names) bys.set(i, (names = new Set([...namesIn(i.artist), ...(i.label ? [i.label] : [])])))
  return names
}

// Whether the record itself matches a search, leaving out what's on it
export function matcher({ q, exact }: Pick<LibraryQuery, 'q' | 'exact'>): (i: LibraryItem) => boolean {
  if (exact) return (i) => namesOf(i).has(q)
  const words = wordsOf(q)
  return (i) => matchesText(i, words)
}

// also: records that match the search some other way, by a song on them, say (see contents.ts)
export type Also = { has: (instanceId: number) => boolean }

export function filterItems(items: LibraryItem[], q: LibraryQuery, also?: Also): LibraryItem[] {
  const matches = matcher(q)
  return items.filter((i) => (matches(i) || also?.has(i.instanceId)) && passes(i, q.filters))
}

// A record that several people in a household have is shown once: as your copy when you have one, else as
// the first of theirs. copies has the ones it stands for, by the one that's shown. Your own copies all
// show, as they do on Discogs. Needs yours first.
export function oneOfEach(items: LibraryItem[]): { shown: LibraryItem[]; copies: Map<number, LibraryItem[]> } {
  const first = new Map<number, LibraryItem>()
  const copies = new Map<number, LibraryItem[]>()
  const shown = items.filter((i) => {
    const same = first.get(i.releaseId)
    if (!same) first.set(i.releaseId, i)
    if (!same || !i.owner) return true
    copies.set(same.instanceId, [...(copies.get(same.instanceId) ?? []), i])
    return false
  })
  return { shown, copies }
}

// ---- sorting and grouping ----

// "The Beatles" sorts under B
export const sortName = (s: string) => fold(s).replace(/^(the|a|an)\s+/, '')

// one comparer for every sort: localeCompare with options sets up a new one on each call, which made
// sorting a big collection several times slower
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
const byText = collator.compare
export const byArtist = (a: { artist: string }, b: { artist: string }) => byText(sortName(a.artist), sortName(b.artist))
export const byTitle = (a: { title: string }, b: { title: string }) => byText(sortName(a.title), sortName(b.title))

// Some sorts need data that lives outside the library: prices, plays, the location field
export type SortContext = {
  value?: (i: LibraryItem) => number | undefined
  paid?: (i: LibraryItem) => number | undefined // what was typed into the purchase price field
  money?: (n: number) => string
  plays?: (i: LibraryItem) => number
  lastPlayed?: (i: LibraryItem) => number | undefined
  location?: (i: LibraryItem) => string | undefined
}

export function sortItems(items: LibraryItem[], sort: SortKey, ctx: SortContext = {}, reversed = false): LibraryItem[] {
  // ties always run A to Z, so reversing the artist sort still lists each artist's records A to Z
  const tie = (a: LibraryItem, b: LibraryItem) => byArtist(a, b) || byTitle(a, b) || yearOf(a) - yearOf(b)
  const num = (f: (i: LibraryItem) => number | undefined) => (a: LibraryItem, b: LibraryItem) => (f(a) ?? 0) - (f(b) ?? 0)
  // low to high, or A to Z
  const ascending: Record<SortKey, (a: LibraryItem, b: LibraryItem) => number> = {
    added: (a, b) => a.dateAdded.localeCompare(b.dateAdded),
    artist: byArtist,
    title: byTitle,
    year: num(yearOf),
    rating: num((i) => i.rating),
    value: num((i) => ctx.value?.(i)),
    paid: num((i) => ctx.paid?.(i)),
    plays: num((i) => ctx.plays?.(i)),
    played: num((i) => ctx.lastPlayed?.(i)),
    location: (a, b) => byText(ctx.location?.(a) ?? '', ctx.location?.(b) ?? ''),
  }
  // records missing what's sorted on go last, whichever way it runs
  const missing: Partial<Record<SortKey, (i: LibraryItem) => boolean>> = {
    year: (i) => !yearOf(i),
    rating: (i) => !i.rating,
    value: (i) => ctx.value?.(i) === undefined,
    paid: (i) => ctx.paid?.(i) === undefined,
    played: (i) => !ctx.lastPlayed?.(i),
    location: (i) => !ctx.location?.(i)?.trim(),
  }
  const dir = DESCENDING[sort] !== reversed ? -1 : 1
  const gone = missing[sort]
  const within = sort === 'year' ? (a: LibraryItem, b: LibraryItem) => byDate(a, b, dir) : () => 0
  return [...items].sort(
    (a, b) => (gone ? Number(gone(a)) - Number(gone(b)) : 0) || dir * ascending[sort](a, b) || within(a, b) || tie(a, b),
  )
}

// Within a year, by month and then day. Undated records go last either way.
function byDate(a: LibraryItem, b: LibraryItem, dir: number) {
  const [, am = 0, ad = 0] = (a.originalDate ?? '').split('-').map(Number)
  const [, bm = 0, bd = 0] = (b.originalDate ?? '').split('-').map(Number)
  for (const [x, y] of [
    [am, bm],
    [ad, bd],
  ]) {
    if (!x || !y) return Number(!x) - Number(!y)
    if (x !== y) return dir * (x - y)
  }
  return 0
}

export type Group = { key: string; label: string; items: LibraryItem[] }

const monthOf = (d: Date) => d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

function playsBand(n: number) {
  if (n >= 10) return 'Played 10+ times'
  if (n >= 5) return 'Played 5 to 9 times'
  if (n >= 2) return 'Played 2 to 4 times'
  return n === 1 ? 'Played once' : 'Never played'
}

const letter = (s: string) => {
  const c = sortName(s).charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : '#'
}

function groupLabel(i: LibraryItem, sort: SortKey, ctx: SortContext): string {
  switch (sort) {
    case 'added': {
      const d = new Date(i.dateAdded)
      return Number.isNaN(d.getTime()) ? 'Unknown' : monthOf(d)
    }
    case 'artist':
      return letter(i.artist)
    case 'title':
      return letter(i.title)
    case 'year':
      return yearOf(i) ? `${decadeOf(yearOf(i))}s` : 'Year unknown'
    case 'rating':
      return i.rating ? `${'★'.repeat(i.rating)}` : 'Not rated'
    case 'value':
      return ctx.value && ctx.money ? valueBracket(ctx.value(i), ctx.money) : ''
    case 'paid': {
      const n = ctx.paid?.(i)
      return n === undefined ? 'No price paid' : ctx.money ? valueBracket(n, ctx.money) : ''
    }
    case 'plays':
      return playsBand(ctx.plays?.(i) ?? 0)
    case 'played': {
      const t = ctx.lastPlayed?.(i)
      return t ? monthOf(new Date(t)) : 'Never played'
    }
    case 'location':
      return ctx.location?.(i)?.trim() || 'No location'
  }
}

// Items must already be sorted; consecutive items with the same label share a group
export function groupItems(items: LibraryItem[], sort: SortKey, ctx: SortContext = {}): Group[] {
  const groups: Group[] = []
  for (const i of items) {
    const label = groupLabel(i, sort, ctx)
    const last = groups.at(-1)
    if (last?.label === label) last.items.push(i)
    else groups.push({ key: `${label}-${groups.length}`, label, items: [i] })
  }
  return groups
}

// ---- facets ----

// a purchase price filter is a range, like "range:10-20" or "range:100-"
const priceRange = (v: string): [number, number] | undefined => {
  const m = /^range:(\d+)-(\d*)$/.exec(v)
  return m ? [Number(m[1]), m[2] ? Number(m[2]) : Infinity] : undefined
}
const inRange = (n: number | undefined, [lo, hi]: [number, number]) => n !== undefined && n >= lo && n < hi

export type FacetOption = { value: string; label: string; count: number }

function count(values: string[][]): FacetOption[] {
  const m = new Map<string, number>()
  for (const vs of values) for (const v of new Set(vs)) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m.entries()]
    .map(([value, n]) => ({ value, label: value, count: n }))
    .sort((a, b) => b.count - a.count || byText(a.value, b.value))
}

export type Facets = {
  folder: FacetOption[]
  format: FacetOption[]
  tag: FacetOption[]
  genre: FacetOption[]
  style: FacetOption[]
  decade: FacetOption[]
  rating: FacetOption[]
  fields: { field: CollectionField; options: FacetOption[] }[]
}

const MAX_FIELD_VALUES = 40 // free-text fields with more values than this aren't useful as filters

// Counts for each filter, ignoring that filter itself, so you can see what
// switching to another value would give.
export function facets(
  items: LibraryItem[],
  q: LibraryQuery,
  folders: Folder[],
  fields: CollectionField[],
  money: (n: number) => string = String,
  also?: Also,
): Facets {
  const matchesQuery = matcher(q)
  const base = items.filter((i) => matchesQuery(i) || also?.has(i.instanceId))
  const without = (k: FacetKey) => base.filter((i) => passes(i, q.filters, k))
  const folderName = new Map(folders.map((f) => [String(f.id), f.name]))
  const matches = matchFields(fields)
  const [playCount, paid] = [fieldFor(matches, 'playCount')?.id, fieldFor(matches, 'purchasePrice')?.id]
  const dates = new Set([fieldFor(matches, 'lastPlayed')?.id, fieldFor(matches, 'purchaseDate')?.id])

  // records with each value, one that several people have counting once, as it's shown
  const tally = (list: LibraryItem[], valuesOf: (i: LibraryItem) => string[]) => {
    const seen = new Set<string>()
    return count(
      list.map((i) =>
        valuesOf(i).filter((v) => {
          const key = `${i.releaseId} ${v}`
          const again = Boolean(i.owner) && seen.has(key)
          seen.add(key)
          return !again
        }),
      ),
    )
  }

  const fieldOptions = (field: CollectionField) => {
    const list = without(`field:${field.id}`)
    // prices go in ranges, as in the By price chart
    if (field.id === paid)
      return PRICE_RANGES.map((r) => ({
        value: `range:${r[0]}-${r[1] === Infinity ? '' : r[1]}`,
        label: rangeLabel(r, money),
        count: oneOfEach(list.filter((i) => inRange(parseMoney(i.fields[field.id] ?? ''), r))).shown.length,
      })).filter((o) => o.count > 0)
    const options = tally(list, (i) => {
      const v = i.fields[field.id]
      // a play count of 0 is the same as never played; a loan goes by who has it
      return v && !(field.id === playCount && v === '0') ? [loanName(v)] : []
    })
    // dates read as dates, newest first
    if (dates.has(field.id))
      return options
        .map((o) => (/^\d{4}-\d{2}-\d{2}$/.test(o.value) ? { ...o, label: formatDay(o.value) } : o))
        .sort((a, b) => byText(b.value, a.value))
    return options
  }

  const decade = tally(without('decade'), (i) => [String(decadeOf(yearOf(i)))])
    .map((o) => ({ ...o, label: o.value === '0' ? 'Unknown' : `${o.value}s` }))
    .sort((a, b) => Number(b.value) - Number(a.value))

  const rating = [5, 4, 3, 2, 1].map((n) => ({
    value: String(n),
    label: n === 5 ? '★★★★★' : `${'★'.repeat(n)} and up`,
    count: oneOfEach(without('rating').filter((i) => i.rating >= n)).shown.length,
  }))

  // every crate, even empty ones, so any of them can be picked. A housemate's crates aren't yours.
  const inCrate = new Map(count(without('folder').map((i) => (i.owner ? [] : [String(i.folderId)]))).map((o) => [o.value, o.count]))
  const folder = [...new Set([...folders.map((f) => String(f.id)), ...inCrate.keys()])]
    .map((id) => ({ value: id, label: folderName.get(id) ?? 'Crate', count: inCrate.get(id) ?? 0 }))
    .sort((a, b) => b.count - a.count || byText(a.label, b.label))

  return {
    folder,
    format: tally(without('format'), (i) => i.formatNames),
    tag: tally(without('tag'), (i) => i.formatTags),
    genre: tally(without('genre'), (i) => i.genres),
    style: tally(without('style'), (i) => i.styles),
    decade,
    rating: rating.filter((r) => r.count > 0),
    fields: fields
      .map((field) => ({ field, options: fieldOptions(field) }))
      .filter((f) => f.options.length > 0 && f.options.length <= MAX_FIELD_VALUES),
  }
}

// ---- export ----

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Same columns as the Discogs collection export, so the file opens the same way
export function toCsv(items: LibraryItem[], folders: Folder[], fields: CollectionField[]): string {
  const folderName = new Map(folders.map((f) => [f.id, f.name]))
  // a housemate's records say whose they are, and importing the file leaves them out
  const theirs = items.some((i) => i.owner)
  const head = [
    'Catalog#',
    'Artist',
    'Title',
    'Label',
    'Format',
    'Rating',
    'Released',
    'release_id',
    'CollectionFolder',
    'Date Added',
    ...fields.map((f) => `Collection ${f.name}`),
    // Platter's own columns go after Discogs' (only Platter imports collection files anyway).
    // The importer finds columns by name, so new ones can be added on the end; just don't start
    // one with "Collection ", which marks a custom field.
    'master_id',
    'Original Year',
    'Original Date',
    ...(theirs ? ['Owner'] : []),
  ]
  const rows = items.map((i) => [
    i.catno ?? '',
    i.artist,
    i.title,
    i.label ?? '',
    i.format,
    i.rating || '',
    i.year || '',
    i.releaseId,
    (!i.owner && folderName.get(i.folderId)) || '',
    i.dateAdded.replace('T', ' ').slice(0, 19),
    ...fields.map((f) => i.fields[f.id] ?? ''),
    i.masterId || '',
    i.originalYear || '',
    i.originalDate ?? '',
    ...(theirs ? [i.owner ?? ''] : []),
  ])
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}
