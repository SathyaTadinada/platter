import type { Release } from '../../api/discogs/types'
import type { LibraryItem } from '../../db/db'
import { cleanLabel, discogsUrl, joinArtists } from '../../lib/format'

// What the page says about a release: from Discogs, or until that's in, from a housemate's copy of it
export function factsOf(r: Release | undefined, theirs: LibraryItem | undefined) {
  if (r) {
    const label = r.labels?.[0]
    return {
      title: r.title,
      artist: joinArtists(r.artists),
      label: label && [cleanLabel(label.name), label.catno !== 'none' && label.catno],
      where: [r.country, r.released?.slice(0, 4) || r.year || theirs?.year],
      format: r.formats?.map(formatText).join(' + ') ?? theirs?.format,
      tags: [...(r.genres ?? []), ...(r.styles ?? [])],
      url: discogsUrl(r.uri),
      digital: Boolean(r.formats?.length && r.formats.every((f) => f.name === 'File')),
    }
  }
  if (theirs) {
    return {
      title: theirs.title,
      artist: theirs.artist,
      label: [theirs.label, theirs.catno],
      where: [theirs.year],
      format: theirs.format,
      tags: [...theirs.genres, ...theirs.styles],
      url: discogsUrl(`/release/${theirs.releaseId}`),
      digital: false,
    }
  }
}

const formatText = (f: NonNullable<Release['formats']>[number]) =>
  [Number(f.qty) > 1 ? `${f.qty}× ${f.name}` : f.name, ...(f.descriptions ?? []), f.text].filter(Boolean).join(', ')
