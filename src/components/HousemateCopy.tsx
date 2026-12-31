import { Check } from 'lucide-react'
import { useState } from 'react'
import { db, type LibraryItem } from '../db/db'
import { useKept } from '../db/kept'
import { useCollectionMeta } from '../hooks/useCollectionMeta'
import { useFieldMatches } from '../hooks/useFields'
import { plural } from '../lib/format'
import { copyable, type Copyable } from '../lib/profile'
import { editCopy, sendUnsent } from '../lib/unsent'
import { Sheet } from './Sheet'
import { toast } from './Toaster'
import { Button, List, Spinner } from './ui'

// A housemate's copy of a record you have too, with what they show about it to copy onto yours. What
// you haven't filled in is picked to start with, and nothing of yours is replaced unless you pick it.
export function HousemateCopy({ owner, copyId, mine, onClose }: { owner: string; copyId: number; mine: LibraryItem; onClose: () => void }) {
  const copy = useKept(`theirs ${owner} ${copyId}`, async () => (await db.housemates.get([owner, copyId]))?.copy ?? null, [owner, copyId])
  const meta = useCollectionMeta()
  const matches = useFieldMatches()
  const [changed, setChanged] = useState<Record<string, boolean>>({}) // from how they start out

  const ready = copy !== undefined && (copy === null || (meta.data && matches))
  const options = copy && meta.data && matches ? copyable(copy, meta.data.fields, matches) : []
  // nowhere to put these in yours, but still theirs to show
  const rest = (copy?.fields ?? []).filter(([name]) => !options.some((o) => o.label === name))
  const yours = (o: Copyable) => (o.to === 'rating' ? '★'.repeat(mine.rating) : (mine.fields[o.to] ?? ''))
  const same = (o: Copyable) => yours(o) === o.value
  const on = (o: Copyable) => !same(o) && (changed[o.key] ?? !yours(o))
  const picked = options.filter(on)

  async function save() {
    const fields: Record<number, string> = {}
    let rating: number | undefined
    for (const o of picked) {
      if (o.to === 'rating') rating = copy!.rating
      else fields[o.to] = o.value
    }
    await editCopy(mine.instanceId, { fields, ...(rating ? { rating } : {}) })
    void sendUnsent()
    onClose()
    toast(`Copied ${plural(picked.length, 'detail')} to your record`, { tone: 'success' })
  }

  return (
    <Sheet
      title={`${owner}’s copy`}
      width="md"
      bodyClassName="p-4"
      onClose={onClose}
      footer={
        options.some((o) => !same(o)) && (
          <Button className="w-full" disabled={!picked.length} onClick={save}>
            {picked.length ? `Copy ${plural(picked.length, 'detail')} to mine` : 'Copy to mine'}
          </Button>
        )
      }
    >
      {!ready ? (
        <Spinner />
      ) : !options.length && !rest.length ? (
        <p className="py-4 text-center text-stone-500">{owner} isn’t sharing any details about this copy.</p>
      ) : (
        <List>
          {options.map((o) => (
            <li key={o.key}>
              <label className={`flex min-h-14 items-center gap-3 px-4 py-2 ${same(o) ? '' : 'cursor-pointer'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-stone-500">{o.label}</span>
                  <span className="block font-medium break-words whitespace-pre-line">{o.value}</span>
                  {!same(o) && yours(o) && <span className="block text-sm break-words text-stone-500">Yours is {yours(o)}</span>}
                </span>
                {same(o) ? (
                  <span className="flex shrink-0 items-center gap-1 text-sm text-stone-500">
                    <Check size={14} aria-hidden />
                    Same as yours
                  </span>
                ) : (
                  <input type="checkbox" checked={on(o)} onChange={(e) => setChanged({ ...changed, [o.key]: e.target.checked })} />
                )}
              </label>
            </li>
          ))}
          {rest.map(([name, value]) => (
            <li key={name} className="px-4 py-2">
              <span className="block text-sm text-stone-500">{name}</span>
              <span className="block font-medium break-words whitespace-pre-line">{value}</span>
            </li>
          ))}
        </List>
      )}
    </Sheet>
  )
}
