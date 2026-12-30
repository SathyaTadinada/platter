import { X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { db, type LibraryItem } from '../db/db'
import { useKept } from '../db/kept'
import { usePlayFields } from '../hooks/plays'
import { NOTE_MAX, notePlay, undoPlay, type Play } from '../lib/plays'
import { sidesLabel, wholePlays } from '../lib/sides'
import { formatDay, localDate } from '../lib/time'
import { sendUnsent } from '../lib/unsent'
import { ConfirmDialog } from './ConfirmDialog'
import { Sheet } from './Sheet'
import { IconButton, inline, List } from './ui'

// Every play of a record in the log, newest first, each with room for a note.
// count: its plays in all, which can be more than the log has
export function PlaysSheet({ item, count, onClose }: { item: LibraryItem; count: number; onClose: () => void }) {
  const ids = usePlayFields()
  const [removing, setRemoving] = useState<Play | null>(null)
  const plays = useKept(`plays ${item.instanceId}`, () => db.plays.where('instanceId').equals(item.instanceId).reverse().sortBy('at'), [
    item.instanceId,
  ])
  const undated = plays ? count - wholePlays(plays).length : 0

  return (
    <Sheet title="Plays" width="md" background="page" bodyClassName="space-y-3 p-4" onClose={onClose}>
      {plays && plays.length > 0 && (
        <List>
          {plays.map((p) => (
            <li key={p.id} className="px-4 py-2">
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">{formatDay(localDate(p.at))}</span>
                  {p.sides && <span className="text-stone-500"> · {sidesLabel(p.sides)}</span>}
                </p>
                <IconButton label="Remove this play" className="-mr-2" disabled={!ids} onClick={() => setRemoving(p)}>
                  <X size={16} />
                </IconButton>
              </div>
              <Note play={p} />
            </li>
          ))}
        </List>
      )}
      {undated > 0 && (
        <p className="px-1 text-sm text-stone-500">{plays?.length ? `${undated} more without a date` : `${undated} without a date`}</p>
      )}
      {removing && ids && (
        <ConfirmDialog
          title="Remove this play?"
          action="Remove"
          onConfirm={async () => {
            setRemoving(null)
            await undoPlay(removing, ids)
            void sendUnsent()
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </Sheet>
  )
}

// Saved as it's typed, so closing the sheet mid-note keeps it
function Note({ play }: { play: Play }) {
  const [text, setText] = useState(play.note ?? '')
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])
  return (
    <textarea
      ref={ref}
      aria-label={`Note on ${formatDay(localDate(play.at))}`}
      placeholder="Add a note"
      value={text}
      rows={1}
      maxLength={NOTE_MAX}
      onChange={(e) => {
        setText(e.target.value)
        void notePlay(play, e.target.value)
      }}
      className={`${inline} -mx-2 block w-[calc(100%+1rem)]! resize-none py-2 text-left! font-normal!`}
    />
  )
}
