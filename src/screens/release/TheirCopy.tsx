import { useSearch } from 'wouter'
import { Row } from '../../components/CopyDetails'
import { Stars } from '../../components/Stars'
import { List, Section } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { useSession } from '../../hooks/session'
import { useAsync } from '../../hooks/useAsync'
import type { CopyDetails, ProfileItem } from '../../lib/profile'

const LONG = 32

// The record as someone's profile published it. Who and which copy are in the address, so a reload or
// shared link keeps them.
export function useProfileRecord(releaseId: number): { owner: string; item: ProfileItem } | null | undefined {
  const params = new URLSearchParams(useSearch())
  const owner = params.get('from')
  const key = params.get('copy')
  const { reader } = useCloud()
  // a link to one of your own copies isn't someone else's copy
  const me = useSession().session?.username.toLowerCase()
  const found = useAsync(
    async () => {
      if (!owner || !key || owner.toLowerCase() === me) return null
      const row = await reader.profileItem(owner, key)
      const item = JSON.parse(row.value) as ProfileItem
      // only for this release, so an old link can't put one record's details on another
      return item.id === releaseId ? { owner, item } : null
    },
    [owner, key, releaseId, me],
    `theirs ${owner} ${key} ${releaseId}`,
  )
  // undefined while it's on its way
  return found.loading ? found.data : (found.data ?? null)
}

// What they show about their copy
export function useTheirCopy(releaseId: number): { owner: string; copy: CopyDetails } | null {
  const found = useProfileRecord(releaseId)
  return found?.item.copy ? { owner: found.owner, copy: found.item.copy } : null
}

// Their copy in the same rows as your own copy's details, so the two read as one kind of thing. Long
// values (notes, usually) go under their name rather than beside it.
export function TheirCopy({
  owner,
  copy,
  profile = true,
}: {
  owner: string
  copy: CopyDetails
  profile?: boolean // a housemate may not have one
}) {
  return (
    <Section title={`${owner}’s copy`} link={profile ? { label: 'View profile', href: `/u/${encodeURIComponent(owner)}` } : undefined}>
      <List>
        {copy.rating ? (
          <Row label="Rating">
            <span className="flex justify-end px-2">
              <Stars value={copy.rating} size={18} />
            </span>
          </Row>
        ) : null}
        {copy.fields?.map(([name, value]) => {
          const long = value.length > LONG || value.includes('\n')
          return (
            <Row key={name} label={name} stacked={long}>
              <span className={`block font-medium break-words ${long ? 'whitespace-pre-line' : 'px-2 text-right'}`}>{value}</span>
            </Row>
          )
        })}
      </List>
    </Section>
  )
}
