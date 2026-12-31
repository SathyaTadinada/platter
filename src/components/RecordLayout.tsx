import { Fragment, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import type { Release } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { songsOf } from '../lib/contents'
import { hasPage } from '../lib/discography'
import { cleanArtist, joiner, plural } from '../lib/format'
import { useOthersWith } from '../hooks/library'
import { useStickyColumn } from '../hooks/useStickyColumn'
import { Cover } from './Cover'
import { Credits, hasSongCredits, SongBy, SongCredits, type Others } from './Credits'
import { Identifiers } from './Identifiers'
import { ListenLinks } from './ListenLinks'
import { PhotosSheet } from './PhotosSheet'
import { DiscogsCredit } from './ReleaseCardView'
import { RecordRow } from './stats'
import { listClass, endsPage, Notice, Section, Spinner, cardClass } from './ui'

export type Tag = { label: string; href?: string }

const pill = 'rounded-full bg-stone-900/5 px-2.5 py-1 text-xs font-medium dark:bg-white/10'

// One record, however it was reached: your own copy, a release from Search, or someone's copy from
// their profile. The cover, photos, and tracklist sit on the left and stay in view on wide screens;
// the record itself, how to listen, and then whatever this visit is about (children) on the right,
// with the identifiers and credit last. On phones the copy's own details come before the tracklist,
// which can be long enough to hide them.
export function RecordLayout({
  releaseId,
  release,
  loading,
  cover,
  own,
  loadPhotos,
  title,
  artist,
  details,
  tags,
  extra,
  error,
  url,
  copy,
  children,
  after,
  tracklist: showTracklist = true,
}: {
  releaseId: number
  release?: Release
  loading?: boolean // the release is on its way
  cover: Pick<LibraryItem, 'cover' | 'thumb'>
  own?: LibraryItem // your copy, whose cover can be picked from the photos
  loadPhotos?: () => Promise<Release> // when release is a copy kept without them
  title: string
  artist: string
  details: (string | null | false | undefined)[]
  tags: Tag[]
  extra?: ReactNode // under the tags: your rating and Play, or that you own it
  error?: string | null
  url: string
  copy?: ReactNode // the details of the copy this page is about
  children?: ReactNode
  after?: ReactNode // under the credit, for something final like removing it
  tracklist?: boolean // false for visitors, who can't get one
}) {
  const stickyColumn = useStickyColumn()
  const [viewing, setViewing] = useState(false)
  const [credits, setCredits] = useState(false)
  const others = useOthersWith(releaseId)
  const photos = release?.images?.length ?? release?.imageCount ?? 0

  const tracklist = showTracklist && (
    <Section
      title="Tracklist"
      action={
        hasSongCredits(songsOf(release?.tracklist))
          ? { label: credits ? 'Hide credits' : 'Show credits', onClick: () => setCredits(!credits) }
          : undefined
      }
    >
      {release ? (
        <Tracklist release={release} artist={artist} credits={credits} others={others} />
      ) : loading ? (
        <Spinner label="Loading tracklist" />
      ) : (
        <p className="text-sm text-stone-500">Tracklist isn’t available right now.</p>
      )}
    </Section>
  )

  return (
    <>
      <div className={`lg:grid lg:grid-cols-[minmax(0,17rem)_1fr] lg:gap-8 xl:grid-cols-[minmax(0,22rem)_1fr] xl:gap-10 ${endsPage}`}>
        <div ref={stickyColumn} className="space-y-6 lg:sticky lg:self-start">
          <div>
            <Cover item={cover} className="mx-auto aspect-square w-full max-w-sm rounded-2xl shadow-xl ring-1 ring-black/10" />
            {/* the way to every photo, and on your own copy to picking its cover */}
            {(photos > 1 || own?.originalCover) && (
              <button
                type="button"
                onClick={() => setViewing(true)}
                className="relative mx-auto mt-3 block rounded-full bg-stone-900/5 px-3 py-1 text-xs font-medium text-stone-600 after:absolute after:-inset-y-2.5 hover:bg-stone-900/10 dark:bg-white/10 dark:text-stone-300 dark:hover:bg-white/15"
              >
                {plural(photos, 'photo')}
              </button>
            )}
          </div>
          <div className="hidden lg:block">{tracklist}</div>
        </div>

        <div className="mt-6 min-w-0 lg:mt-0">
          <p className="text-2xl font-bold tracking-tight lg:text-3xl">{title}</p>
          <p className="text-lg text-stone-600 dark:text-stone-300">
            {showTracklist && release ? <Artists artists={release.artists} /> : artist}
          </p>
          <div className="mt-2 space-y-0.5 text-sm text-stone-500">
            {details.filter(Boolean).map((d) => (
              <p key={d as string}>{d}</p>
            ))}
          </div>
          <Tags key={releaseId} tags={tags} />

          <div className="mt-4 space-y-3">
            {extra}
            <ListenLinks releaseId={releaseId} artist={artist} title={title} identifiers={release?.identifiers} />
          </div>

          {error && (
            <div className="mt-4">
              <Notice tone="error">{error}</Notice>
            </div>
          )}

          <div className="mt-6">
            {copy}
            <div className="lg:hidden">{tracklist}</div>
            {children}
            {showTracklist && release && <Credits release={release} others={others} />}
            {/* shown even when empty, so a pressing with nothing listed doesn't look like a missing section */}
            {release && (
              <Section title="Identifiers">
                <Identifiers identifiers={release.identifiers ?? []} />
              </Section>
            )}
            <Section>
              <DiscogsCredit url={url} />
            </Section>
            {after}
          </div>
        </div>
      </div>
      {viewing && release && <PhotosSheet release={release} own={own} load={loadPhotos} onClose={() => setViewing(false)} />}
    </>
  )
}

// Each opens their albums
function Artists({ artists }: { artists: Release['artists'] }) {
  return artists.map(({ id, name, join }, i) => (
    <Fragment key={i}>
      {hasPage(name) ? (
        <Link
          href={`/artist?${new URLSearchParams({ name, ...(id && { id: String(id) }) })}`}
          className="underline decoration-stone-300 underline-offset-4 hover:decoration-current dark:decoration-stone-600"
        >
          {cleanArtist(name)}
        </Link>
      ) : (
        cleanArtist(name)
      )}
      {i < artists.length - 1 && joiner(join)}
    </Fragment>
  ))
}

function Tracklist({ release, artist, credits, others }: { release: Release; artist: string; credits: boolean; others: Others }) {
  const tracks = release.tracklist ?? []
  if (!tracks.length) return <p className="text-sm text-stone-500">No tracklist on Discogs.</p>
  return (
    <ol className={`${cardClass} overflow-clip`}>
      {tracks.map((t, i) =>
        t.type_ === 'heading' ? (
          <li key={i} className="bg-stone-50 px-4 py-2 text-xs font-semibold tracking-wide text-stone-500 uppercase dark:bg-stone-950/50">
            {t.title}
          </li>
        ) : (
          <li key={i} className="flex gap-3 border-t border-stone-100 px-4 py-2 text-sm first:border-t-0 dark:border-stone-800">
            <span className="w-8 shrink-0 text-stone-500 tabular-nums">{t.position}</span>
            <span className="min-w-0 flex-1">
              {t.title}
              <SongBy track={t} artist={artist} others={others} />
              {credits && <SongCredits track={t} others={others} />}
            </span>
            {t.duration && <span className="shrink-0 text-stone-500 tabular-nums">{t.duration}</span>}
          </li>
        ),
      )}
    </ol>
  )
}

// Your copies of this release and of its other pressings, each opening its own page
export function YourCopies({
  title,
  items,
  releaseId,
  same,
}: {
  title: string
  items: LibraryItem[]
  releaseId: number
  same: string // what a copy of this very pressing is called here
}) {
  if (!items.length) return null
  return (
    <Section title={title}>
      <ul className={listClass}>
        {items.map((o) => (
          <li key={o.instanceId}>
            <RecordRow
              item={o}
              detail={
                o.releaseId === releaseId ? same : [o.label, o.catno, o.year || null].filter(Boolean).join(' · ') || 'Another pressing'
              }
            />
          </li>
        ))}
      </ul>
    </Section>
  )
}

const FEW = 8 // tags shown before the rest fold away
const link = `${pill} hover:bg-stone-900/10 dark:hover:bg-white/15`

function Tags({ tags }: { tags: Tag[] }) {
  const [all, setAll] = useState(false)
  // a genre can also be one of its styles ("Classical" is both), so each shows once
  const once = tags.filter((t, i) => tags.findIndex((o) => o.label === t.label) === i)
  if (!once.length) return null
  // folding away one or two would save nothing
  const long = once.length > FEW + 2
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {(long && !all ? once.slice(0, FEW) : once).map((t) =>
        t.href ? (
          <Link key={t.label} href={t.href} className={link}>
            {t.label}
          </Link>
        ) : (
          <span key={t.label} className={pill}>
            {t.label}
          </span>
        ),
      )}
      {long && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={`${link} text-stone-500`}>
          {all ? 'Show fewer' : `+${once.length - FEW} more`}
        </button>
      )}
    </div>
  )
}
