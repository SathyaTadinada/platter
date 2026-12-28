import { deleteInstance, editInstance, setFieldValue } from '../../api/discogs/endpoints'
import { toast } from '../../components/Toaster'
import { db, type LibraryItem } from '../../db/db'
import { useSignedIn } from '../../hooks/session'
import { invalidateCollectionMeta } from '../../hooks/useCollectionMeta'
import { applyFields, runBulk } from '../../lib/bulk'
import { plural } from '../../lib/format'
import { forgetCopy, sendUnsent, targetOf } from '../../lib/unsent'

type Progress = (done: number, total: number) => void

// Moving, removing, and editing the picked records, all of them yours. onDone: once it's said how it went
export function useBulk(records: LibraryItem[], onDone: () => void) {
  const { client, username } = useSignedIn()

  async function run(kind: 'remove' | 'move', folderId?: number, onProgress?: Progress) {
    // edits still on their way go first, or they'd land on top of this
    if (kind === 'move') await sendUnsent()
    const r = await runBulk(
      records,
      async (i) => {
        if (kind === 'remove') {
          await deleteInstance(client, username, await targetOf(i))
          await db.collection.delete(i.instanceId)
          await forgetCopy(i.instanceId)
        } else {
          await editInstance(client, username, await targetOf(i), { folder_id: folderId })
          await db.collection.update(i.instanceId, { folderId })
        }
      },
      onProgress,
    )
    invalidateCollectionMeta()
    const done = `${kind === 'remove' ? 'Removed' : 'Moved'} ${plural(r.done.length, 'record')}`
    if (r.failed.length) toast(`${done}. ${r.failed.length} failed: ${r.failed[0].error}`, { tone: 'error' })
    else toast(done, { tone: 'success' })
    onDone()
  }

  async function editFields(changes: Record<number, string>, onProgress: Progress) {
    let changed = 0
    await sendUnsent()
    const r = await runBulk(
      records,
      async (i) => {
        const wrote = await applyFields(
          i.fields,
          changes,
          async (id, v) => setFieldValue(client, username, await targetOf(i), id, v),
          (written) => db.collection.update(i.instanceId, (row) => void Object.assign(row.fields, written)),
        )
        if (wrote) changed++
      },
      onProgress,
    )
    const same = r.done.length - changed
    const updated = `Updated ${plural(changed, 'record')}`
    if (r.failed.length) toast(`${updated}. ${r.failed.length} failed: ${r.failed[0].error}`, { tone: 'error' })
    else if (!changed) toast(`Nothing to change. ${same === 1 ? 'It' : 'They'} already had those values.`, { tone: 'success' })
    else toast(`${updated}${same ? `. ${same} already matched.` : ''}`, { tone: 'success' })
    onDone()
  }

  return { run, editFields }
}
