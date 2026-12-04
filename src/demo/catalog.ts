// The demo's own small Discogs catalog. Discogs stopped answering signed-out requests on 2026-12-01,
// so the demo looks up records, album years, and searches here instead (built by
// scripts/record-demo-catalog.mjs). Prices are made up, like the collection's value.
import data from './catalog.json'
import type { MarketplaceStats, Release, SearchParams, SearchResult } from '../api/discogs/types'
import { fold, joinArtists } from '../lib/library'

type Catalog = {
  releases: Record<string, Release>
  masters: Record<string, { id: number; year: number; main_release: number }>
  dates: Record<string, string | undefined> // other main releases, only for when the album came out
}
const catalog = data as unknown as Catalog

export const catalogRelease = (id: number): Release | undefined => catalog.releases[id]

// A main release the catalog doesn't have is only ever asked for its date
export function catalogReleaseOrDate(id: number): Release | undefined {
  if (catalog.releases[id]) return catalog.releases[id]
  if (id in catalog.dates)
    return { id, title: '', uri: '', artists: [], labels: [], formats: [], identifiers: [], released: catalog.dates[id] }
}

export const catalogMaster = (id: number) => catalog.masters[id]

// A made-up but stable price, the same one each record adds to the collection's value
export const demoPrice = (id: number) => 6 + ((id * 7919) % 4500) / 100

export function demoStats(id: number): MarketplaceStats {
  // a few with nothing for sale, so that shows too
  if (id % 11 === 0) return { num_for_sale: 0, lowest_price: null, blocked_from_sale: false }
  return { num_for_sale: 1 + (id % 17), lowest_price: { value: demoPrice(id), currency: 'USD' }, blocked_from_sale: false }
}

const words = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const compact = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '')
const artistOf = (r: Release) => joinArtists(r.artists)

function asResult(r: Release): SearchResult {
  const image = r.images?.[0]
  return {
    id: r.id,
    type: 'release',
    title: `${artistOf(r)} - ${r.title}`,
    year: r.year ? String(r.year) : undefined,
    country: r.country,
    format: r.formats.flatMap((f) => [f.name, ...(f.descriptions ?? [])]),
    formats: r.formats,
    label: r.labels.map((l) => l.name),
    catno: r.labels[0]?.catno,
    barcode: r.identifiers.map((i) => i.value),
    master_id: r.master_id,
    thumb: image?.uri150 ?? r.thumb,
    cover_image: image?.uri,
    uri: r.uri.replace('https://www.discogs.com', ''),
    genre: r.genres,
    style: r.styles,
  }
}

// Discogs' database search, roughly: every word of q somewhere in the record, the artist and title
// where they belong, a catalog number among the labels', and a barcode among any identifier (runouts
// included, as Discogs does)
export function searchCatalog(p: SearchParams): SearchResult[] {
  const found = Object.values(catalog.releases).filter((r) => {
    const artist = fold(artistOf(r))
    if (p.artist && !words(p.artist).every((w) => artist.includes(w))) return false
    if (p.release_title && !words(p.release_title).every((w) => fold(r.title).includes(w))) return false
    if (p.q) {
      const all = fold([artistOf(r), r.title, ...r.labels.flatMap((l) => [l.name, l.catno])].join(' '))
      if (!words(p.q).every((w) => all.includes(w))) return false
    }
    if (p.catno && !r.labels.some((l) => compact(l.catno).includes(compact(p.catno!)))) return false
    if (p.barcode) {
      const code = compact(p.barcode)
      if (code.length < 3 || !r.identifiers.some((i) => compact(i.value).includes(code))) return false
    }
    return Boolean(p.artist || p.release_title || p.q || p.catno || p.barcode)
  })
  // the album itself before other records that only mention it
  const title = p.q ?? p.release_title
  const exact = (r: Release) => Number(Boolean(title) && fold(r.title) !== fold(title!))
  return found.sort((a, b) => exact(a) - exact(b) || (a.year ?? 0) - (b.year ?? 0)).map(asResult)
}
