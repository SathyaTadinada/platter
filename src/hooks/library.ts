import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db, getSetting, type LibraryItem } from '../db/db'
import { lastKept, useKept } from '../db/kept'
import { findInside, findNamed, namesOn, type Contents } from '../lib/contents'
import { recordsOf } from '../lib/household'
import { matcher, namesOf, oneOfEach, parseQuery, type LibraryQuery } from '../lib/library'
import { libraryItems } from '../lib/masters'
import { SYNC_MAX_AGE } from '../lib/sync'
import { useHousehold } from './household'
import { useSession } from './session'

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

// Your copies of a release, and of the album's other pressings
export function useCopies(releaseId?: number, masterId?: number) {
  return useKept(
    `copies ${releaseId} ${masterId}`,
    async () => {
      const [copies, album] = await Promise.all([
        releaseId ? db.collection.where('releaseId').equals(releaseId).toArray() : [],
        masterId ? db.collection.where('masterId').equals(masterId).toArray() : [],
      ])
      return { copies, pressings: album.filter((i) => i.releaseId !== releaseId) }
    },
    [releaseId, masterId],
  )
}

// What's in your collection, to check a list of releases against
export const useOwned = () =>
  useKept(
    'owned',
    async () => {
      const all = await db.collection.toArray()
      return {
        releases: new Set(all.map((i) => i.releaseId)),
        masters: new Set(all.map((i) => i.masterId).filter(Boolean)),
        covers: new Map(all.map((i) => [i.releaseId, i.thumb ?? i.cover])),
      }
    },
    [],
  )

export const useWanted = (releaseId?: number) =>
  useKept(`wanted ${releaseId}`, async () => Boolean(releaseId && (await db.wants.get(releaseId))), [releaseId])

const NOTHING: ReadonlyMap<number, string> = new Map()

const useContents = (wanted: boolean) =>
  useKept<Map<number, Contents> | null>(
    `contents ${wanted}`,
    async () => (wanted ? new Map((await db.contents.toArray()).map((c) => [c.releaseId, c])) : null),
    [wanted],
  )

// Records with a song, a credit, or a company that a search matches when nothing about the record itself
// does, and what it was. unread is how many haven't been looked up yet.
export function useFoundInside(items: LibraryItem[] | undefined, { q, exact }: LibraryQuery) {
  const searching = Boolean(q.trim())
  const contents = useContents(searching)
  return useMemo(() => {
    if (!items || !contents || !searching) return { found: NOTHING, unread: 0 }
    const found = new Map<number, string>()
    const matches = matcher({ q, exact })
    let unread = 0
    for (const i of items) {
      const c = contents.get(i.releaseId)
      if (!c) unread++
      else if (!matches(i)) {
        const note = exact ? findNamed(c, q) : findInside(c, q, `${i.title} ${i.artist}`)
        if (note) found.set(i.instanceId, note)
      }
    }
    return { found, unread }
  }, [items, contents, searching, q, exact])
}

// How many records in Collection have someone on them, by their whole name, or 0 when this release is the
// only one. Nothing until that's known. Counts the same records the link to them shows.
export function useOthersWith(releaseId: number): ((name: string) => number) | undefined {
  const username = useSession().session?.username.toLowerCase() ?? ''
  const { others, items: theirs } = useHousehold()
  const library = useLibrary()
  const contents = useContents(true)
  return useMemo(() => {
    if (!library || !contents) return
    const picked = parseQuery('').whose?.toLowerCase()
    const whose = others.length && (picked === username || others.some((m) => m.username === picked)) ? picked : undefined
    const items = oneOfEach(recordsOf(library.items, theirs, whose, username)).shown
    return (name) => {
      const has = items.filter((i) => {
        const c = contents.get(i.releaseId)
        return namesOf(i).has(name) || (c && namesOn(c).has(name))
      })
      return has.some((i) => i.releaseId !== releaseId) ? has.length : 0
    }
  }, [library, contents, theirs, others, username, releaseId])
}
