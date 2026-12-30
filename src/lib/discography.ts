import type { SearchResult } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { cleanArtist, realImage, splitTitle } from './format'
import { fold } from './library'

// Someone's albums, from a Discogs search. Its own list for an artist has every single, reissue, and
// guest spot (10,945 for David Bowie), and doesn't say which are albums.

export type Album = {
  id: number // the album's, or the release's when it only came out once
  release: boolean
  title: string
  artist: string
  year: number
  cover?: string
  thumb?: string
  compilation: boolean
  own?: LibraryItem
  wanted: boolean
}

const NOBODY = new Set(['Various', 'Unknown Artist', 'No Artist'])
export const hasPage = (name: string) => !NOBODY.has(name)

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const wordsOf = (s: string) =>
  fold(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const JOIN = String.raw`\s*(?:[,/&+;]|\b(?:and|feat\.?|featuring|with|vs\.?|x)(?=\s))\s*`

const GROUP = String.raw`(?: (?:Duo|Trio|Quartet|Quintet|Sextet|Septet|Octet|Nonet|Big Band|Orchestra))`

// Whether an album's artists, as search writes them, include this one. "Prince" also finds Prince Royce, and
// "Nirvana" finds Nirvana (2). A star marks another spelling, which can be anyone's, so it has to look like the name.
// The Cannonball Adderley Quintet is his too.
export function isBy(name: string, artists: string): boolean {
  const end = `(?:\\*|\\s=|${JOIN}|$)`
  const whole = new RegExp(`(?:^|${JOIN})(?:${escaped(name)}${GROUP}?|The ${escaped(name)}${GROUP})${end}`, 'iu')
  if (whole.test(artists)) return true
  const words = wordsOf(cleanArtist(name))
  return artists.split(new RegExp(JOIN, 'iu')).some((a) => {
    if (!a.endsWith('*')) return false
    const theirs = wordsOf(a)
    if (!theirs.length) return false
    if (theirs.join('') === words.join('')) return true
    // "Eno*" for Brian Eno, and "Julian Cannonball Adderley*" for Cannonball Adderley
    return words.length > 1 && (theirs.every((w) => words.includes(w)) || words.every((w) => theirs.includes(w)))
  })
}

// Oldest first, with the ones you have marked. An album you own is there even if it's a bootleg.
export function albumsBy(
  name: string,
  results: SearchResult[],
  owned: LibraryItem[],
  wants: { releaseId: number; masterId?: number }[],
): Album[] {
  const albums = new Map<string, Album>()
  for (const r of results) {
    const release = r.type === 'release'
    const mine = (i: { releaseId: number; masterId?: number }) => (release ? i.releaseId === r.id : i.masterId === r.id)
    const own = owned.find(mine)
    const format = r.format ?? []
    if (!isBy(name, r.title.split(' - ')[0]) || (!own && format.includes('Unofficial Release'))) continue
    const { artist, title } = splitTitle(r.title)
    albums.set(`${r.type} ${r.id}`, {
      id: r.id,
      release,
      title,
      artist,
      year: Number(r.year) || 0,
      cover: own?.cover ?? realImage(r.cover_image),
      thumb: own?.thumb ?? realImage(r.thumb),
      compilation: format.includes('Compilation'),
      own,
      wanted: wants.some(mine),
    })
  }
  return [...albums.values()].sort((a, b) => (a.year || 9999) - (b.year || 9999) || a.title.localeCompare(b.title))
}
