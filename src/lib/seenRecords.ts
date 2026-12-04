import type { ProfileItem } from './profile'

// Records seen on profiles in this tab. Discogs won't answer anyone who isn't signed in, so a
// visitor's record page shows what the profile published about it.
export type SeenRecord = Omit<ProfileItem, 'copy'>

const records = new Map<number, SeenRecord>()

const isRecord = (x: Record<string, unknown>): x is SeenRecord =>
  typeof x.id === 'number' && typeof x.title === 'string' && typeof x.artist === 'string'

// Anything a profile read brings back: rows, their summaries, the pinned record. Values are often
// JSON in a string.
export function noteRecords(data: unknown, depth = 0): void {
  if (depth > 8 || !data) return
  if (typeof data === 'string') {
    if (data.startsWith('{') || data.startsWith('[')) {
      try {
        noteRecords(JSON.parse(data), depth + 1)
      } catch {
        // not JSON after all
      }
    }
    return
  }
  if (typeof data !== 'object') return
  if (Array.isArray(data)) {
    for (const x of data) noteRecords(x, depth + 1)
    return
  }
  const o = data as Record<string, unknown>
  if (isRecord(o)) {
    // a pinned or top record has only a few details; the ones it has are the same as its row's
    const { copy: _, ...seen } = o as ProfileItem
    records.set(o.id, { ...records.get(o.id), ...seen })
  }
  for (const v of Object.values(o)) noteRecords(v, depth + 1)
}

export const seenRecord = (id: number) => records.get(id)
