// What someone writes about themselves for their profile: a bio, their setup, links, and a pinned record.
// Plain text, shown to whoever can see the profile.

import { BIO_MAX, handleFrom, hasLink, LINK_NAMES, LINK_SERVICES, SETUP_MAX, validHandle, type Links } from './links'
import { oneOf, readJson, SyncError } from './shared'

const SETUP_SLOTS = ['turntable', 'cartridge', 'preamp', 'amp', 'speakers'] as const
export type SetupSlot = (typeof SETUP_SLOTS)[number]
export type Setup = Partial<Record<SetupSlot, string>>

// One line or a few, without control characters or runs of blank lines
function cleanText(x: unknown, max: number, lines: boolean): string {
  if (typeof x !== 'string') throw new SyncError(400, 'Bad text')
  const text = x
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(lines ? /\n{3,}/g : /\n+/g, lines ? '\n\n' : ' ')
    .trim()
  if ([...text].length > max) throw new SyncError(400, 'Too long')
  if (hasLink(text)) throw new SyncError(400, 'Links can’t go on a profile')
  return text
}

function parseSetup(x: unknown): Setup {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new SyncError(400, 'Bad setup')
  const out: Setup = {}
  for (const [key, value] of Object.entries(x as Record<string, unknown>)) {
    const slot = oneOf(SETUP_SLOTS, key, 'setup')
    const text = cleanText(value, SETUP_MAX, false)
    if (text) out[slot] = text
  }
  return out
}

// A record pinned to the top of a profile: enough to show it and open it
export type Pinned = { id: number; title: string; artist: string; thumb?: string }
export type About = {
  bio: string
  setup: Setup
  links: Links
  location: string
  pronouns: string
  pinned: Pinned | null
  playing: boolean // the record they last played goes up with their picture
}
const LOCATION_MAX = 40
const PRONOUNS_MAX = 20

function parseLinks(x: unknown): Links {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new SyncError(400, 'Bad links')
  const out: Links = {}
  for (const [key, value] of Object.entries(x as Record<string, unknown>)) {
    const service = oneOf(LINK_SERVICES, key, 'links')
    if (typeof value !== 'string') throw new SyncError(400, 'Bad links')
    const handle = handleFrom(service, value)
    if (!handle) continue
    if (!validHandle(service, handle)) throw new SyncError(400, `That isn’t a ${LINK_NAMES[service]} username`)
    out[service] = handle
  }
  return out
}

function parsePinned(x: unknown): Pinned | null {
  if (x === null || x === undefined || x === '') return null
  const p = x as Pinned
  const text = (t: unknown) => typeof t === 'string' && t.trim().length > 0 && t.length <= 200
  if (typeof p !== 'object' || !Number.isInteger(p.id) || p.id <= 0 || !text(p.title) || !text(p.artist)) {
    throw new SyncError(400, 'Bad record')
  }
  // only Discogs' own pictures, the same as every cover in the app
  const thumb = typeof p.thumb === 'string' && /^https:\/\/i\.discogs\.com\//.test(p.thumb) && p.thumb.length <= 500 ? p.thumb : undefined
  return { id: p.id, title: p.title.trim(), artist: p.artist.trim(), ...(thumb ? { thumb } : {}) }
}

// The columns of a profile it's kept in
export type AboutColumns = {
  bio: string
  setup: string
  links: string
  location: string
  pronouns: string
  pinned: string
  playing: number
}

export function readAbout(row: Partial<AboutColumns>): About {
  return {
    bio: row.bio ?? '',
    setup: readJson(row.setup, parseSetup, {}),
    links: readJson(row.links, parseLinks, {}),
    location: row.location ?? '',
    pronouns: row.pronouns ?? '',
    pinned: readJson(row.pinned, parsePinned, null),
    playing: row.playing === 1,
  }
}

export function parseAbout(input: unknown): About {
  if (!input || typeof input !== 'object') throw new SyncError(400, 'Bad profile')
  const x = input as Record<string, unknown>
  return {
    bio: cleanText(x.bio ?? '', BIO_MAX, true),
    setup: parseSetup(x.setup ?? {}),
    links: parseLinks(x.links ?? {}),
    location: cleanText(x.location ?? '', LOCATION_MAX, false),
    pronouns: cleanText(x.pronouns ?? '', PRONOUNS_MAX, false),
    pinned: parsePinned(x.pinned),
    playing: x.playing === true,
  }
}

export const aboutColumns = (a: About): AboutColumns => ({
  ...a,
  setup: JSON.stringify(a.setup),
  links: JSON.stringify(a.links),
  pinned: a.pinned ? JSON.stringify(a.pinned) : '',
  playing: a.playing ? 1 : 0,
})
