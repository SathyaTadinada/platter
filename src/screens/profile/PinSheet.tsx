import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { RecordRow } from '../../components/stats'
import { List, SearchField } from '../../components/ui'
import { db } from '../../db/db'
import type { Pinned } from '../../lib/cloudApi'
import { matchesText, wordsOf } from '../../lib/library'

const SHOWN = 60

// Picking a record from your own collection to pin to the top of your profile
export function PinSheet({ onPick, onClose }: { onPick: (record: Pinned) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const records = useLiveQuery(() => db.collection.orderBy('dateAdded').reverse().toArray(), [])
  const words = wordsOf(q)
  const found = (records ?? []).filter((r) => matchesText(r, words))

  return (
    <Sheet title="Pin a record" width="md" bodyClassName="p-4" onClose={onClose}>
      <div className="space-y-3">
        <SearchField label="Find a record" placeholder="Find a record" value={q} onChange={setQ} />
        <List>
          {found.slice(0, SHOWN).map((r) => (
            <li key={r.instanceId}>
              <RecordRow item={r} onClick={() => onPick({ id: r.releaseId, title: r.title, artist: r.artist, thumb: r.thumb })} />
            </li>
          ))}
        </List>
        {records && !found.length && <p className="px-1 text-sm text-stone-500">No records match.</p>}
      </div>
    </Sheet>
  )
}
