// The demo's own small catalog, since Discogs won't answer signed-out requests. Built by
// scripts/record-demo-catalog.mjs. Prices are made up.
import data from './catalog.json'
import type { MarketplaceStats, Release, SearchParams, SearchResult } from '../api/discogs/types'
import { songsOf } from '../lib/contents'
import { joinArtists } from '../lib/format'
import { fold } from '../lib/library'

type Catalog = {
  releases: Record<string, Release>
  masters: Record<string, { id: number; year: number; main_release: number }>
  dates: Record<string, string | undefined> // other main releases, only for when the album came out
}
const catalog = data as unknown as Catalog

export const catalogReleases = () => Object.values(catalog.releases)
export const catalogRelease = (id: number): Release | undefined => catalog.releases[id]

// main releases outside the catalog, only asked for their date
export function catalogReleaseOrDate(id: number): Release | undefined {
  if (catalog.releases[id]) return catalog.releases[id]
  if (id in catalog.dates)
    return { id, title: '', uri: '', artists: [], labels: [], formats: [], identifiers: [], released: catalog.dates[id] }
}

export const catalogMaster = (id: number) => catalog.masters[id]

// stable, and the same amount each record adds to the collection's value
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

// Roughly Discogs' search. A barcode matches any identifier, runouts included, as on Discogs.
export function searchCatalog(p: SearchParams): SearchResult[] {
  const found = Object.values(catalog.releases).filter((r) => {
    const artist = fold(artistOf(r))
    const has = (typed: string, text: string) => words(typed).every((w) => fold(text).includes(w))
    const songs = songsOf(r.tracklist)
    const people = [r, ...songs].flatMap((x) => [...(x.artists ?? []), ...(x.extraartists ?? [])]).map((a) => a.name)
    if (p.artist && !has(p.artist, artist)) return false
    if (p.release_title && !has(p.release_title, r.title)) return false
    if (p.q) {
      const all = [artistOf(r), r.title, ...r.labels.flatMap((l) => [l.name, l.catno]), ...songs.map((t) => t.title), ...people]
      if (!has(p.q, all.join(' '))) return false
    }
    if (p.track && !songs.some((t) => has(p.track!, t.title))) return false
    if (p.credit && !people.some((n) => has(p.credit!, n))) return false
    if (p.label && ![...r.labels, ...(r.companies ?? [])].some((l) => has(p.label!, l.name))) return false
    if (p.country && fold(r.country ?? '') !== fold(p.country)) return false
    if (p.genre && !r.genres?.includes(p.genre)) return false
    if (p.style && !r.styles?.some((s) => has(p.style!, s))) return false
    if (p.format && !r.formats.some((f) => [f.name, ...(f.descriptions ?? [])].includes(p.format!))) return false
    if (p.year) {
      const [from, to = from] = p.year.split('-').map(Number)
      if (!r.year || r.year < from || r.year > to) return false
    }
    if (p.catno && !r.labels.some((l) => compact(l.catno).includes(compact(p.catno!)))) return false
    if (p.barcode) {
      const code = compact(p.barcode)
      if (code.length < 3 || !r.identifiers.some((i) => compact(i.value).includes(code))) return false
    }
    // more than how to page through it
    return Object.entries(p).some(([k, v]) => v && !['type', 'per_page', 'page'].includes(k))
  })
  // exact titles first
  const title = p.q ?? p.release_title
  const exact = (r: Release) => Number(Boolean(title) && fold(r.title) !== fold(title!))
  return found.sort((a, b) => exact(a) - exact(b) || (a.year ?? 0) - (b.year ?? 0)).map(asResult)
}

// Someone's albums. In a file of its own that isn't saved for offline, since only the demo's artist pages use it.
export async function searchAlbums(artist: string): Promise<SearchResult[]> {
  const albums = (await import('./albums.json')).default as unknown as Record<string, Omit<SearchResult, 'type' | 'uri'>[]>
  return (albums[artist] ?? []).map((a) => ({ ...a, type: 'master', uri: `/master/${a.id}` }))
}
