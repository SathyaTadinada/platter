import { useHousehold } from '../hooks/household'
import { householdNote } from '../lib/household'
import { RecordRow, statList } from './stats'
import { Section } from './ui'

// Your housemates' copies of a release and of its other pressings, each opening theirs
export function HouseholdCopies({ releaseId, masterId, except }: { releaseId: number; masterId?: number; except?: number }) {
  const { items } = useHousehold()
  const found = items
    .filter((i) => i.instanceId !== except && (i.releaseId === releaseId || (masterId && i.masterId === masterId)))
    .sort((a, b) => Number(b.releaseId === releaseId) - Number(a.releaseId === releaseId))
  if (!found.length) return null
  return (
    <Section title="In your household">
      <ul className={statList}>
        {found.map((i) => (
          <li key={i.instanceId}>
            <RecordRow
              item={i}
              detail={[i.owner, ...(i.releaseId === releaseId ? ['This pressing'] : [i.label, i.catno, i.year || null])]
                .filter(Boolean)
                .join(' · ')}
            />
          </li>
        ))}
      </ul>
    </Section>
  )
}

// "sam has this", for badges on search results, scans, and lists
export function useHouseholdNote() {
  const { owners } = useHousehold()
  return (releaseId: number, masterId?: number) => householdNote(owners(releaseId, masterId))
}
