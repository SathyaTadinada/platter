import { useSyncExternalStore } from 'react'
import type { DiscogsClient } from '../api/discogs/client'
import { getFields, getFolders } from '../api/discogs/endpoints'
import type { CollectionField, Folder } from '../api/discogs/types'
import { useSignedIn } from './session'
import { useAsync } from './useAsync'

type Meta = { folders: Folder[]; fields: CollectionField[] }

// Folders and custom fields change rarely; keep them for a few minutes so
// moving between screens doesn't refetch every time.
let cache: { at: number; user: string; meta: Meta } | null = null
const MAX_AGE = 5 * 60 * 1000

// Bumped when crates or fields change, so open screens fetch again
let version = 0
const listeners = new Set<() => void>()

export const invalidateCollectionMeta = () => {
  cache = null
  version++
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

export async function loadCollectionMeta(client: DiscogsClient, username: string, maxAge = MAX_AGE): Promise<Meta> {
  if (cache && cache.user === username && Date.now() - cache.at < maxAge) return cache.meta
  const [{ folders }, { fields }] = await Promise.all([getFolders(client, username), getFields(client, username)])
  const meta = { folders: folders.filter((f) => f.id !== 0), fields: [...fields].sort((a, b) => a.position - b.position) }
  cache = { at: Date.now(), user: username, meta }
  return meta
}

export function useCollectionMeta() {
  const { client, username } = useSignedIn()
  const v = useSyncExternalStore(subscribe, () => version)
  return useAsync(() => loadCollectionMeta(client, username), [client, username, v])
}
