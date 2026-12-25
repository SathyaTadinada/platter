import { useLiveQuery } from 'dexie-react-hooks'
import { db, getSetting, type LibraryItem } from '../db/db'
import { lastKept, useKept } from '../db/kept'
import { libraryItems } from '../lib/masters'
import { SYNC_MAX_AGE } from '../lib/sync'

type Library = { items: LibraryItem[]; syncedAt: number | undefined }

export const isCurrent = (syncedAt: number | undefined) => syncedAt !== undefined && Date.now() - syncedAt < SYNC_MAX_AGE

// The collection and when it was last synced, read together: records without their time would look
// out of date. One kept from too long ago isn't used, since it may have synced since.
export const useLibrary = () =>
  useKept<Library>(
    'library',
    async () => {
      const [items, syncedAt] = await Promise.all([libraryItems(), getSetting<number>('collectionSyncedAt')])
      return { items, syncedAt }
    },
    [],
    (l) => isCurrent(l.syncedAt),
  )

// One record, or null when it isn't in the collection. Opened from the collection, it's there at once.
export function useRecord(instanceId: number) {
  const found = useLiveQuery(async () => (await db.collection.get(instanceId)) ?? null, [instanceId])
  return found === undefined ? lastKept<Library>('library')?.items.find((i) => i.instanceId === instanceId) : found
}
