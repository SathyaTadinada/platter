import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db, getSetting, type LibraryItem } from '../db/db'
import { lastKept, useKept } from '../db/kept'
import { findInside, type Contents } from '../lib/contents'
import { matchesText, wordsOf } from '../lib/library'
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

const NOTHING: ReadonlyMap<number, string> = new Map()

// Records with a song, a credit, or a company that a search matches when nothing about the record itself
// does, and what it was. unread is how many haven't been looked up yet.
export function useFoundInside(items: LibraryItem[] | undefined, q: string) {
  const searching = Boolean(q.trim())
  const contents = useKept<Map<number, Contents> | null>(
    `contents ${searching}`,
    async () => (searching ? new Map((await db.contents.toArray()).map((c) => [c.releaseId, c])) : null),
    [searching],
  )
  return useMemo(() => {
    if (!items || !contents || !searching) return { found: NOTHING, unread: 0 }
    const found = new Map<number, string>()
    const words = wordsOf(q)
    let unread = 0
    for (const i of items) {
      const c = contents.get(i.releaseId)
      if (!c) unread++
      else if (!matchesText(i, words)) {
        const note = findInside(c, q, `${i.title} ${i.artist}`)
        if (note) found.set(i.instanceId, note)
      }
    }
    return { found, unread }
  }, [items, contents, searching, q])
}
