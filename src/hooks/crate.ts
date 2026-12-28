import { useEffect, useState } from 'react'
import type { Folder } from '../api/discogs/types'
import { getSetting } from '../db/db'

// The crate a record is added to, starting with the last one used while it's still there
export function useCrateChoice(folders: Folder[] | undefined) {
  const [folderId, setFolderId] = useState<number>()
  useEffect(() => {
    if (!folders?.length || folderId) return
    getSetting<number>('lastFolderId').then((last) => setFolderId((now) => now ?? startWith(folders, last)))
  }, [folders, folderId])
  return [folderId, setFolderId] as const
}

function startWith(folders: Folder[], last?: number) {
  const folder = folders.find((f) => f.id === last) ?? folders.find((f) => f.name === 'Uncategorized') ?? folders[0]
  return folder?.id
}
