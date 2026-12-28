import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import type { DiscogsClient } from '../api/discogs/client'
import { getFields } from '../api/discogs/endpoints'
import { db, getSetting, type LibraryItem } from '../db/db'
import { useKept } from '../db/kept'
import { fieldId, matchFields, type FieldKey, type FieldMap } from '../lib/fields'
import { useCollectionMeta } from './useCollectionMeta'

// The user's custom fields lined up with Platter's, honoring manual mapping
// (null while they load)
export function useFieldMatches() {
  return useFieldState().matches
}

export function useFieldState() {
  const meta = useCollectionMeta()
  const map = useKept('fieldMap', async () => (await getSetting<FieldMap>('fieldMap')) ?? {}, [])
  const matches = useMemo(() => (meta.data && map ? matchFields(meta.data.fields, map) : null), [meta.data, map])
  return { matches, error: meta.error }
}

// The same straight from Discogs, for pages about setting them up, since you go there to add some and come back
export async function askForFields(client: DiscogsClient, username: string) {
  const [{ fields }, map] = await Promise.all([getFields(client, username), getSetting<FieldMap>('fieldMap')])
  return matchFields(fields, map ?? {})
}

// Values already used in a field across the collection, most common first,
// e.g. the stores you buy from or the shelves you use
export function useFieldSuggestions(matches: ReturnType<typeof useFieldMatches>, keys: FieldKey[]) {
  const ids = useMemo(() => keys.map((k) => fieldId(matches, k)), [matches, keys])
  return (
    useLiveQuery(async () => {
      const items: LibraryItem[] = await db.collection.toArray()
      return ids.map((id) => {
        if (id === undefined) return []
        const counts = new Map<string, number>()
        for (const i of items) {
          const v = i.fields[id]?.trim()
          if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
        }
        return [...counts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([v]) => v)
          .slice(0, 30)
      })
    }, [ids.join(',')]) ?? keys.map(() => [])
  )
}
