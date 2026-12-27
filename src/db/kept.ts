import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'

// The last answers to what pages asked for, from the database, Discogs, or Platter's server, so a page
// opened again shows them in its first frame rather than coming up empty until they're back. Not for
// longer than Discogs lets its data be shown.
const MAX_AGE = 6 * 60 * 60 * 1000
const kept = new Map<string, { value: unknown; at: number }>()

export function keep(key: string, value: unknown) {
  // putting back the one that's there doesn't make it newer
  if (kept.get(key)?.value !== value) kept.set(key, { value, at: Date.now() })
}
export function lastKept<T>(key: string) {
  const last = kept.get(key)
  return last && Date.now() - last.at < MAX_AGE ? (last.value as T) : undefined
}
export const forgetKept = () => kept.clear()

// useLiveQuery, starting from the last answer to the same key. deps is what the key is made of, and
// usable can turn a kept answer down.
export function useKept<T>(key: string, query: () => Promise<T>, deps: unknown[], usable: (value: T) => boolean = () => true) {
  // tagged with its key: when that changes, the last answer sticks around until the new one is in
  const found = useLiveQuery(async () => {
    const value = await query()
    keep(key, value)
    return { key, value }
  }, deps)
  if (found?.key === key) return found.value
  const last = lastKept<T>(key)
  return last !== undefined && usable(last) ? last : found?.value
}

// useState, starting from what it was the last time the page was open
export function useKeptState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => lastKept<T>(key) ?? initial)
  useEffect(() => keep(key, value), [key, value])
  return [value, setValue] as const
}
