import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'wouter'
import { deleteFolder, renameFolder } from '../api/discogs/endpoints'
import type { Folder } from '../api/discogs/types'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { NewCrateDialog } from '../components/CrateSelect'
import { Button, IconButton, List, LoadError, Notice, Screen, Spinner } from '../components/ui'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { useSignedIn } from '../hooks/session'
import { invalidateCollectionMeta, useCollectionMeta } from '../hooks/useCollectionMeta'
import { plural } from '../lib/format'

const UNCATEGORIZED = 1 // Discogs' built-in folder; it can't be renamed or deleted

export function Crates() {
  const { client, username } = useSignedIn()
  const meta = useCollectionMeta()
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<Folder | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(fn: () => Promise<unknown>) {
    setError(null)
    try {
      await fn()
      invalidateCollectionMeta()
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  async function remove(f: Folder) {
    setDeleting(true)
    await run(() => deleteFolder(client, username, f.id))
    setDeleting(false)
    setConfirmDelete(null)
  }

  // counted here, so records just added or moved are in
  const counts = useKept(
    'crateCounts',
    async () => {
      const n = new Map<number, number>()
      for (const { folderId } of await db.collection.toArray()) n.set(folderId, (n.get(folderId) ?? 0) + 1)
      return n
    },
    [],
  )
  const folders = (meta.data?.folders ?? []).map((f) => ({ ...f, count: counts ? (counts.get(f.id) ?? 0) : f.count }))

  return (
    <Screen
      title="Crates"
      back="/settings"
      width={meta.loading && !meta.data ? 'full' : 'narrow'}
      actions={
        <IconButton label="New crate" onClick={() => setCreating(true)}>
          <Plus size={22} />
        </IconButton>
      }
    >
      {meta.loading && !meta.data && <Spinner />}
      {meta.error && <LoadError error={meta.error} onRetry={meta.reload} />}
      {error && (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <List>
        {folders.map((f) => (
          <li key={f.id} className={`flex min-h-14 ${editing === f.id ? 'items-center gap-2 px-4 py-2' : ''}`}>
            {editing === f.id ? (
              <form
                className="flex flex-1 flex-wrap items-center gap-2 sm:flex-nowrap"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (name.trim()) run(() => renameFolder(client, username, f.id, name.trim())).then((ok) => ok && setEditing(null))
                }}
              >
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-label="Crate"
                  autoComplete="off"
                  autoFocus
                  className="min-h-10 w-full min-w-0 rounded-lg border border-stone-300 bg-transparent px-3 sm:w-auto sm:flex-1 dark:border-stone-700"
                />
                <Button type="submit" className="min-h-10 flex-1 sm:flex-none">
                  Save
                </Button>
                <Button variant="ghost" className="min-h-10 flex-1 sm:flex-none" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <>
                {/* opens the crate in Collection, like a Row link */}
                <Link
                  href={`/?folder=${f.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 px-4 py-2 hover:bg-stone-50 active:bg-stone-100 dark:hover:bg-stone-800/50 dark:active:bg-stone-800"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.name}</span>
                    <span className="text-sm text-stone-500">{plural(f.count, 'record')}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-stone-400" aria-hidden />
                </Link>
                {f.id !== UNCATEGORIZED && (
                  <span className="flex items-center gap-2 pr-2">
                    <IconButton
                      label={`Rename ${f.name}`}
                      onClick={() => {
                        setEditing(f.id)
                        setName(f.name)
                      }}
                    >
                      <Pencil size={18} />
                    </IconButton>
                    <IconButton label={`Delete ${f.name}`} onClick={() => setConfirmDelete(f)} danger>
                      <Trash2 size={18} />
                    </IconButton>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </List>

      {confirmDelete &&
        (confirmDelete.count > 0 ? (
          <ConfirmDialog title={`${confirmDelete.name} isn’t empty`} onCancel={() => setConfirmDelete(null)}>
            Move its {plural(confirmDelete.count, 'record')} to another crate first. Discogs can only delete empty crates.
          </ConfirmDialog>
        ) : (
          <ConfirmDialog
            title={`Delete ${confirmDelete.name}?`}
            action="Delete"
            busy={deleting ? 'Deleting…' : null}
            onConfirm={() => remove(confirmDelete)}
            onCancel={() => setConfirmDelete(null)}
          />
        ))}

      {creating && <NewCrateDialog onClose={() => setCreating(false)} onCreated={() => setCreating(false)} />}
    </Screen>
  )
}
