import { Link } from 'wouter'
import { coverArtUrl, type MbRelease } from '../../api/musicbrainz'
import { buttonClass, Notice } from '../../components/ui'

// A barcode Discogs doesn't have, but MusicBrainz does
export function MbNotice({ mb }: { mb: MbRelease }) {
  return (
    <div className="mb-4 flex gap-3 rounded-2xl bg-stone-100 p-3 dark:bg-stone-900">
      <img
        src={coverArtUrl(mb.mbid)}
        alt=""
        className="size-16 shrink-0 rounded-lg object-cover"
        onError={(e) => (e.currentTarget.hidden = true)}
      />
      <p className="text-sm text-stone-700 dark:text-stone-300">
        This barcode isn’t on Discogs. Showing results for <b>{mb.artist}</b> – <b>{mb.title}</b>
        {mb.date ? ` (${mb.date.slice(0, 4)})` : ''} from MusicBrainz.
      </p>
    </div>
  )
}

export function NothingFound({ barcode, mb }: { barcode: string; mb: MbRelease[] }) {
  const guess = mb[0]
  const titleSearch = new URLSearchParams({ mode: 'title', ...(guess ? { artist: guess.artist, title: guess.title } : {}) })
  return (
    <div className="space-y-4">
      <Notice tone="info">
        No match on Discogs for {barcode}.
        {guess ? ` MusicBrainz lists it as ${guess.artist} – ${guess.title}, but that isn’t on Discogs either.` : ''}
      </Notice>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Try the catalog number on the spine or label. Many older records aren’t listed by barcode.
      </p>
      <div className="grid gap-2">
        <Link href="/search?mode=catno" className={buttonClass('primary')}>
          Search by catalog number
        </Link>
        <Link href={`/search?${titleSearch}`} className={buttonClass('secondary')}>
          Search by artist and title
        </Link>
        <Link href="/scan" className={buttonClass('ghost')}>
          Scan again
        </Link>
      </div>
    </div>
  )
}
