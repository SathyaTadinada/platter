import { useMemo } from 'react'
import { useSearch } from 'wouter'
import { getAlbums } from '../api/discogs/endpoints'
import { onDiscogs } from '../components/Credits'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { Empty, FilterChip, LoadError, Screen, Section, Spinner } from '../components/ui'
import { db } from '../db/db'
import { useKept, useKeptState } from '../db/kept'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { albumsBy, type Album } from '../lib/discography'
import { cleanArtist } from '../lib/format'
import { coverGrid, CoverTile } from './collection/RecordTiles'

type Show = 'all' | 'own' | 'new'
const shows = (show: Show, a: Album) => show === 'all' || (show === 'own') === Boolean(a.own)

// yours, the release when there's only the one, or every pressing to pick from
const hrefOf = (a: Album) =>
  a.own
    ? `/collection/${a.own.instanceId}`
    : a.release
      ? `/release/${a.id}`
      : `/results?${new URLSearchParams({ artist: a.artist, title: a.title })}`

// Someone's albums in order, with the ones you have marked. Opened from the artist on a record.
export function Artist() {
  const p = new URLSearchParams(useSearch())
  const name = p.get('name') ?? ''
  const { client } = useSignedIn()
  const [show, setShow] = useKeptState<Show>(`albumsShown ${name}`, 'all')
  const found = useAsync(() => getAlbums(client, name), [client, name], `albums ${name}`)
  const yours = useKept('albumsOwned', async () => ({ owned: await db.collection.toArray(), wants: await db.wants.toArray() }), [])
  const albums = useMemo(
    () => (found.data && yours ? albumsBy(name, found.data.results, yours.owned, yours.wants) : undefined),
    [found.data, yours, name],
  )
  const count = (s: Show) => albums?.filter((a) => shows(s, a)).length ?? 0
  const shown = albums?.filter((a) => shows(show, a)) ?? []
  const title = cleanArtist(name)

  const grid = (list: Album[]) => (
    <ul className={coverGrid}>
      {list.map((a) => (
        <li key={`${a.release} ${a.id}`} className="min-w-0">
          <CoverTile
            item={{ ...a, artist: [a.year || null, a.artist !== title && a.artist].filter(Boolean).join(' · ') }}
            href={hrefOf(a)}
            mark={a.own ? 'You own this' : a.wanted ? 'On your wantlist' : undefined}
          />
        </li>
      ))}
    </ul>
  )
  const compilations = shown.filter((a) => a.compilation)

  return (
    <Screen title={title} back="/" width={albums || found.error ? 'wide' : 'full'}>
      {found.error ? (
        <LoadError error={found.error} onRetry={found.reload} />
      ) : !albums ? (
        <Spinner label="Loading albums" />
      ) : (
        <>
          {!albums.length && <Empty title="No albums on Discogs" />}
          {count('own') > 0 && count('new') > 0 && (
            <div className="mb-4 flex flex-wrap gap-2">
              {(
                [
                  ['all', 'All'],
                  ['own', 'You own'],
                  ['new', 'Not owned'],
                ] as const
              ).map(([s, label]) => (
                <FilterChip key={s} label={label} count={count(s)} on={s === show} onClick={() => setShow(s)} />
              ))}
            </div>
          )}
          {shown.length > compilations.length && <Section>{grid(shown.filter((a) => !a.compilation))}</Section>}
          {compilations.length > 0 && <Section title="Compilations">{grid(compilations)}</Section>}
          {found.data?.more && <p className="mb-4 text-sm text-stone-500">Discogs has more than fit here.</p>}
          <DiscogsCredit url={onDiscogs({ name: title, page: p.get('id') ? `artist/${p.get('id')}` : undefined, role: '' })} />
        </>
      )}
    </Screen>
  )
}
