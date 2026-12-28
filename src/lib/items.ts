import type { CollectionItem, Release, SearchFormat, SearchResult, WantItem as ApiWant } from '../api/discogs/types'
import type { LibraryItem, WantItem } from '../db/db'
import { ALL_MEDIA, cleanLabel, describeFormats, joinArtists, realImage, splitTitle } from './format'

// Records as Platter keeps them, from the ways Discogs describes one

const unique = (list: string[]) => [...new Set(list)]

const formatsOf = (formats: SearchFormat[] = [], fallback?: string[]) => ({
  format: describeFormats(formats, fallback) ?? '',
  // what the Format filter offers; "All Media" isn't a format (see format.ts)
  formatNames: unique(formats.map((f) => f.name)).filter((n) => n !== ALL_MEDIA),
  // "LP", "Album", "Reissue", and so on, for the Format details filter
  formatTags: unique(formats.flatMap((f) => f.descriptions ?? [])),
})

// Discogs writes "none" for a release without a catalog number
const labelOf = (name?: string, catno?: string) => ({
  label: name && cleanLabel(name),
  catno: catno && catno !== 'none' ? catno : undefined,
})

const coverOf = (r: Release) => ({
  thumb: realImage(r.images?.[0]?.uri150 ?? r.thumb),
  cover: realImage(r.images?.[0]?.uri),
})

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
    ...labelOf(b.labels[0]?.name, b.labels[0]?.catno),
    ...formatsOf(b.formats),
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
    ...coverOf(r),
    year: r.year || undefined,
    format: describeFormats(r.formats),
    dateAdded: now.toISOString(),
  }
}

// A record just added, so the library shows it right away: from its page, or from a search

export function itemFromRelease(r: Release, instanceId: number, folderId: number, now = new Date()): LibraryItem {
  return {
    instanceId,
    releaseId: r.id,
    masterId: r.master_id ?? 0,
    folderId,
    title: r.title,
    artist: joinArtists(r.artists),
    year: r.year || 0,
    ...coverOf(r),
    ...labelOf(r.labels?.[0]?.name, r.labels?.[0]?.catno),
    ...formatsOf(r.formats),
    genres: r.genres ?? [],
    styles: r.styles ?? [],
    dateAdded: now.toISOString(),
    rating: 0,
    fields: {},
  }
}

export function itemFromSearch(r: SearchResult, instanceId: number, folderId: number, now = new Date()): LibraryItem {
  return {
    instanceId,
    releaseId: r.id,
    masterId: r.master_id ?? 0,
    folderId,
    ...splitTitle(r.title),
    year: Number(r.year) || 0,
    thumb: realImage(r.thumb),
    cover: realImage(r.cover_image),
    ...labelOf(r.label?.[0], r.catno),
    ...formatsOf(r.formats, r.format),
    genres: r.genre ?? [],
    styles: r.style ?? [],
    dateAdded: now.toISOString(),
    rating: 0,
    fields: {},
  }
}
