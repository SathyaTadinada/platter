import { useState } from 'react'
import { Link } from 'wouter'
import type { useOthersWith } from '../hooks/library'
import { cleanArtist, discogsPage, plural } from '../lib/format'
import { creditsOf, withPage, type Named } from '../lib/contents'
import { joinArtists } from '../lib/library'
import type { Release, Track } from '../api/discogs/types'
import { List, Section } from './ui'

const FEW = 6 // roles shown before "Show all"

export type Others = ReturnType<typeof useOthersWith>

// Someone on other records in the collection links to those, with how many there are. Anyone else links to
// their page on Discogs.
function Name({ who: { name, page }, others }: { who: Named; others: Others }) {
  if (!others) return name
  const n = others(name)
  if (n)
    return (
      <Link
        href={`/?${new URLSearchParams({ q: name, exact: page ?? 'name' })}`}
        title={`${plural(n, 'record')} in Collection`}
        className="hover:underline"
      >
        {name} <span className="text-xs text-stone-500 tabular-nums">{n}</span>
      </Link>
    )
  return (
    <a
      href={(page && discogsPage(page)) ?? `https://www.discogs.com/search/?${new URLSearchParams({ q: name })}`}
      target="_blank"
      rel="noopener"
      title="On Discogs"
      className="hover:underline"
    >
      {name}
    </a>
  )
}

// People with the same role go on one line, as on Discogs
function byRole(credits: Named[]): [string, Named[]][] {
  const roles = new Map<string, Named[]>()
  for (const c of credits) {
    const all = roles.get(c.role) ?? []
    if (!all.some((o) => o.name === c.name)) roles.set(c.role, [...all, c])
  }
  return [...roles]
}

const Names = ({ names, others }: { names: Named[]; others: Others }) =>
  names.map((who, i) => (
    <span key={who.name}>
      {i > 0 && ', '}
      <Name who={who} others={others} />
    </span>
  ))

export function Credits({ release, others }: { release: Release; others: Others }) {
  const [all, setAll] = useState(false)
  const roles = byRole(creditsOf(release))
  if (!roles.length) return null
  const more = roles.length > FEW + 1
  return (
    <Section
      title="Credits"
      action={more ? { label: all ? 'Show fewer' : `Show all ${roles.length}`, onClick: () => setAll(!all) } : undefined}
    >
      <List>
        {(all || !more ? roles : roles.slice(0, FEW)).map(([role, names]) => (
          <li key={role} className="px-4 py-2.5">
            <p className="text-xs text-stone-500">{role}</p>
            <p className="mt-0.5 text-sm break-words">
              <Names names={names} others={others} />
            </p>
          </li>
        ))}
      </List>
    </Section>
  )
}

// shown with the song itself, so left out of its credits ("Vocals [Featuring]")
const FEATURING = /\bfeaturing\b/i

// Who a song is by when it isn't simply the record's artist, with anyone featured
export function songBy(t: Track, artist: string): string {
  const by = t.artists?.length ? joinArtists(t.artists) : ''
  const guests = (t.extraartists ?? []).filter((c) => FEATURING.test(c.role)).map((c) => cleanArtist(c.name))
  const main = by && by !== artist ? by : ''
  return [main, guests.length ? `${main ? 'feat.' : 'Feat.'} ${guests.join(', ')}` : ''].filter(Boolean).join(' ')
}

export const hasSongCredits = (tracks: Track[]) => tracks.some((t) => t.extraartists?.some((c) => !FEATURING.test(c.role)))

export function SongCredits({ track, others }: { track: Track; others: Others }) {
  return byRole((track.extraartists ?? []).filter((c) => !FEATURING.test(c.role)).map(withPage)).map(([role, names]) => (
    <span key={role} className="mt-0.5 block text-xs text-stone-500">
      {role}{' '}
      <span className="text-stone-700 dark:text-stone-300">
        <Names names={names} others={others} />
      </span>
    </span>
  ))
}
