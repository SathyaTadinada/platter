import type { ProfileItem } from './profile'

// Records seen on profiles in this tab, for a visitor's record page (Discogs won't answer visitors)
export type SeenRecord = Omit<ProfileItem, 'copy'>

const records = new Map<number, SeenRecord>()

const isRecord = (x: Record<string, unknown>): x is SeenRecord =>
  typeof x.id === 'number' && typeof x.title === 'string' && typeof x.artist === 'string'

// Takes any profile read. Row values are JSON strings.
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
    // a pinned or top record has fewer details than its row, never different ones
    const { copy: _, ...seen } = o as ProfileItem
    records.set(o.id, { ...records.get(o.id), ...seen })
  }
  for (const v of Object.values(o)) noteRecords(v, depth + 1)
}

export const seenRecord = (id: number) => records.get(id)
