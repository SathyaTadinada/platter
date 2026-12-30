import type { GuestRecord } from '../../worker/guests'
import type { LibraryItem } from '../db/db'
import type { CloudApi } from './cloudApi'
import { prefListeners, readPref, removePref, writePref } from './prefs'

// Record Requests, on the device they're opened on: the code guests get in with, and until when. Only kept here,
// since it's this device that hears what they ask for.
const KEY = 'platter.guests'
const PAGE = 250 // as worker/guests has it
const MOST = 60 * PAGE

export type GuestSession = { code: string; until: number }

export const guestsNow = () => readPref(KEY)
export function parseGuests(stored: string | null, now = Date.now()): GuestSession | null {
  try {
    const s = JSON.parse(stored ?? 'null') as GuestSession | null
    return s && s.until > now ? s : null
  } catch {
    return null
  }
}
export const forgetGuests = () => removePref(KEY)

// The sheet with the code and what's been asked for, which opens over any page
let sheet: 'closed' | 'starting' | 'open' = 'closed'
const listeners = new Set<() => void>()
export const guestSheet = () => sheet
export function showGuests(next: typeof sheet) {
  sheet = next
  listeners.forEach((l) => l())
}

export const subscribeGuests = (l: () => void) => {
  listeners.add(l)
  prefListeners.add(l)
  return () => {
    listeners.delete(l)
    prefListeners.delete(l)
  }
}

// What a guest sees of a record. One of each pressing, newest first, and none of a housemate's.
export function forGuests(items: LibraryItem[]): GuestRecord[] {
  const seen = new Set<number>()
  return [...items]
    .filter((i) => !i.owner)
    .sort((a, b) => Date.parse(b.dateAdded) - Date.parse(a.dateAdded))
    .filter((i) => !seen.has(i.releaseId) && seen.add(i.releaseId))
    .map((i) => ({
      id: i.instanceId,
      title: i.title,
      artist: i.artist,
      year: i.originalYear || i.year || undefined,
      format: i.format.split(', ').slice(0, 2).join(', ') || undefined,
      cover: i.cover ?? i.thumb,
    }))
    .slice(0, MOST)
}

// Opens a session with these records. The code is only kept once they're all there.
export async function openGuests(api: CloudApi, items: LibraryItem[]) {
  const records = forGuests(items)
  const session = await api.startGuests()
  for (let page = 0; page * PAGE < records.length; page++) {
    await api.sendGuestRecords(page, records.slice(page * PAGE, (page + 1) * PAGE), (page + 1) * PAGE >= records.length)
  }
  writePref(KEY, JSON.stringify(session))
}

export const guestLink = (code: string) => `${location.origin}/guest#${code}`
