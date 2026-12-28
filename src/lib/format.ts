import type { SearchFormat, SearchResult } from '../api/discogs/types'

export type ReleaseCard = {
  id: number
  artist: string
  title: string
  thumb?: string
  cover?: string
  label?: string
  catno?: string
  year?: string
  country?: string
  format?: string
  masterId?: number
  discogsUrl: string
  raw: SearchResult
}

// "Artist (2)" -> "Artist"; Discogs adds numbers to tell same-named artists apart
export const cleanArtist = (name: string) => name.replace(/\s\(\d+\)$/, '').replace(/\*$/, '')

// labels get the same numbers ("Darkroom (4)")
export const cleanLabel = (name: string) => name.replace(/\s\(\d+\)$/, '')

// Discogs gives each artist a joiner for the next one: "&", "feat.", or plain ","
export function joiner(join?: string): string {
  const j = join?.trim()
  if (!j || j === ',') return ', '
  return /^[,;/]$/.test(j) ? `${j} ` : ` ${j} `
}

export const joinArtists = (artists: { name: string; join?: string }[]) =>
  artists.map((a, i) => cleanArtist(a.name) + (i < artists.length - 1 ? joiner(a.join) : '')).join('')

export function splitTitle(full: string): { artist: string; title: string } {
  const i = full.indexOf(' - ')
  if (i < 0) return { artist: '', title: full }
  // several artists come as one name here, each with its own number ("Justice (3) Feat. Michael McDonald")
  return { artist: cleanArtist(full.slice(0, i)).replace(/\s\(\d+\)(?=[\s,])/g, ''), title: full.slice(i + 3) }
}

// Discogs files notes about a whole multi-format release ("Limited Edition" on a box
// with an LP and a CD) under a pseudo-format called "All Media"
export const ALL_MEDIA = 'All Media'

export function describeFormats(formats?: SearchFormat[], fallback?: string[]): string | undefined {
  if (formats?.length) {
    const extras = (f: SearchFormat) => [...(f.descriptions ?? []), ...(f.text ? [f.text] : [])]
    const media = formats
      .filter((f) => f.name !== ALL_MEDIA)
      .map((f) => {
        const qty = Number(f.qty) > 1 ? `${f.qty}× ` : ''
        const extra = extras(f)
        return qty + f.name + (extra.length ? `, ${extra.join(', ')}` : '')
      })
      .join(' + ')
    const whole = formats.filter((f) => f.name === ALL_MEDIA).flatMap(extras)
    return [media, whole.join(', ')].filter(Boolean).join(' · ') || undefined
  }
  if (fallback?.length) return [...new Set(fallback.filter((f) => f !== ALL_MEDIA))].join(', ') || undefined
}

export function discogsUrl(uri: string): string {
  return uri.startsWith('http') ? uri : `https://www.discogs.com${uri}`
}

// Discogs uses a placeholder "spacer.gif" when there is no image
export const realImage = (url?: string) => (url && !url.endsWith('spacer.gif') ? url : undefined)

export function toCard(r: SearchResult): ReleaseCard {
  const { artist, title } = splitTitle(r.title)
  return {
    id: r.id,
    artist,
    title,
    thumb: realImage(r.thumb),
    cover: realImage(r.cover_image),
    label: r.label?.[0] && cleanLabel(r.label[0]),
    catno: r.catno && r.catno !== 'none' ? r.catno : undefined,
    year: r.year && r.year !== '0' ? r.year : undefined,
    country: r.country,
    format: describeFormats(r.formats, r.format),
    masterId: r.master_id || undefined,
    discogsUrl: discogsUrl(r.uri),
    raw: r,
  }
}

// "Very Good Plus (VG+)" -> "VG+", "Near Mint (NM or M-)" -> "NM"
export const shortGrade = <T extends string | undefined>(condition: T): T =>
  (condition?.match(/\(([^)]+)\)/)?.[1].split(' or ')[0] ?? condition) as T

// Messages as sentences, for listing after one of our own: "Value too long" -> "Value too long."
export const sentences = (messages: string[]) => messages.map((m) => (/[.!?]$/.test(m.trim()) ? m.trim() : `${m.trim()}.`)).join(' ')

export const discogsUser = (name: string) => `https://www.discogs.com/user/${encodeURIComponent(name)}`
// where the picture is changed: Discogs' API can't do it
export const DISCOGS_PROFILE_SETTINGS = 'https://www.discogs.com/settings/user'
// someone's page, or a company's, from "artist/123" or "label/123"
export const discogsPage = (page: string) => (/^(artist|label)\/\d+$/.test(page) ? `https://www.discogs.com/${page}` : undefined)
export const discogsCollection = (name: string) => `${discogsUser(name)}/collection`

// "1 record", "1,204 records"
export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`

// "2.5" under 10 hours, "14" or "1,032" above
export const hoursText = (h: number) => (h < 10 ? h.toFixed(1) : Math.round(h).toLocaleString())

// "A", "A and B", "A, B, and C"
export const andList = (names: string[]) =>
  names.length > 2 ? `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}` : names.join(' and ')
