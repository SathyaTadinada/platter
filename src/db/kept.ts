import { useLiveQuery } from 'dexie-react-hooks'

// The last answers to what pages read from the database, so a page opened again shows them in its
// first frame rather than coming up empty until the database is read
const kept = new Map<string, unknown>()

export const keep = (key: string, value: unknown) => void kept.set(key, value)
export const lastKept = <T>(key: string) => kept.get(key) as T | undefined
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
