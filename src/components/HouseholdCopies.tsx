import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { LibraryItem } from '../db/db'
import { useHousehold } from '../hooks/household'
import { householdNote } from '../lib/household'
import { HousemateCopy } from './HousemateCopy'
import { Avatar } from './Profile'
import { RecordRow } from './stats'
import { listClass, Section } from './ui'

// Your housemates' copies of a release and of its other pressings, each opening theirs. On your own
// record's page (mine), the same pressing opens over it, since the page would be about the same record.
export function HouseholdCopies({
  releaseId,
  masterId,
  except,
  mine,
}: {
  releaseId: number
  masterId?: number
  except?: number
  mine?: LibraryItem
}) {
  const { items, others } = useHousehold()
  const [open, setOpen] = useState<LibraryItem | null>(null)
  const found = items
    .filter((i) => i.instanceId !== except && (i.releaseId === releaseId || (masterId && i.masterId === masterId)))
    .sort((a, b) => Number(b.releaseId === releaseId) - Number(a.releaseId === releaseId))
  if (!found.length) return null
  return (
    <Section title="In your household">
      <ul className={listClass}>
        {found.map((i) => (
          <li key={`${i.owner} ${i.instanceId}`}>
            {mine && i.releaseId === releaseId ? (
              <button
                type="button"
                onClick={() => setOpen(i)}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50"
              >
                <Avatar src={others.find((m) => m.username === i.owner)?.picture ?? undefined} name={i.owner!} size="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{i.owner}</span>
                  <span className="block truncate text-xs text-stone-500">This pressing</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-stone-400" aria-hidden />
              </button>
            ) : (
              <RecordRow
                item={i}
                detail={[i.owner, ...(i.releaseId === releaseId ? ['This pressing'] : [i.label, i.catno, i.year || null])]
                  .filter(Boolean)
                  .join(' · ')}
              />
            )}
          </li>
        ))}
      </ul>
      {open && mine && <HousemateCopy owner={open.owner!} copyId={open.instanceId} mine={mine} onClose={() => setOpen(null)} />}
    </Section>
  )
}

// "sam has this", for badges on search results, scans, and lists
export function useHouseholdNote() {
  const { owners } = useHousehold()
  return (releaseId: number, masterId?: number) => householdNote(owners(releaseId, masterId))
}
