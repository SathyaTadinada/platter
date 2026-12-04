import { useSearch } from 'wouter'
import { RecordLayout } from '../../components/RecordLayout'
import { buttonClass, Screen, Spinner, useBack } from '../../components/ui'
import { discogsUrl } from '../../lib/format'
import { seenRecord } from '../../lib/seenRecords'
import { TheirCopy, useProfileRecord } from './TheirCopy'

// A record from someone's profile, for a visitor without Platter: what the profile published about it
// and their copy, read-only, with Back to the profile it came from. Discogs only answers people who are
// signed in, so the tracklist and the rest are a Discogs link away.
export function VisitorRelease({ id }: { id: string }) {
  const releaseId = Number(id)
  const found = useProfileRecord(releaseId)
  const from = new URLSearchParams(useSearch()).get('from')
  const back = useBack(from ? `/u/${encodeURIComponent(from)}` : '/')
  const record = found?.item ?? seenRecord(releaseId)
  const url = discogsUrl(`/release/${releaseId}`)

  if (!record) {
    return (
      <Screen title="" back={back} width={found === undefined ? 'full' : 'narrow'}>
        {found === undefined ? (
          <Spinner />
        ) : (
          <div className="py-10 text-center">
            <a href={url} target="_blank" rel="noopener" className={buttonClass('secondary')}>
              View on Discogs
            </a>
          </div>
        )}
      </Screen>
    )
  }

  const year = record.year ? String(record.year) : null
  return (
    <Screen title={record.title} back={back} width="wide" backdrop={record.cover ?? record.thumb}>
      <RecordLayout
        releaseId={releaseId}
        cover={{ cover: record.cover, thumb: record.thumb }}
        title={record.title}
        artist={record.artist}
        details={[record.label, year, record.format]}
        tags={[]}
        tracklist={false}
        url={url}
      >
        {found?.item.copy && <TheirCopy owner={found.owner} copy={found.item.copy} />}
      </RecordLayout>
    </Screen>
  )
}
