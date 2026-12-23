import { useRef } from 'react'
import { toast } from '../components/Toaster'
import type { LibraryItem } from '../db/db'
import { download, today } from '../lib/download'
import { toCsv } from '../lib/library'
import { useSignedIn } from './session'
import { loadCollectionMeta } from './useCollectionMeta'

// Saves records as a CSV. Without the crates and fields it would lose crate names, conditions, and
// notes, so it waits for them, and saves nothing if they can't be loaded.
export function useExportCollection() {
  const { client, username } = useSignedIn()
  const running = useRef(false)
  return async (items: LibraryItem[] | Promise<LibraryItem[]>) => {
    if (running.current) return
    running.current = true
    try {
      const [records, { folders, fields }] = await Promise.all([items, loadCollectionMeta(client, username, Infinity)])
      download(`${username}-collection-${today()}.csv`, toCsv(records, folders, fields), 'text/csv')
    } catch (e) {
      toast(`Couldn’t export your collection. ${(e as Error).message}`, { tone: 'error' })
    } finally {
      running.current = false
    }
  }
}
