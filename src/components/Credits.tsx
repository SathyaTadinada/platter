import { useState } from 'react'
import { Link } from 'wouter'
import { cleanArtist } from '../lib/format'
import { creditOf, creditsOf, type Credit } from '../lib/contents'
import { joinArtists } from '../lib/library'
import type { Release, Track } from '../api/discogs/types'
import { List, Section } from './ui'

const FEW = 6 // roles shown before "Show all"

// Everything in the collection a person or company is on
const Name = ({ children }: { children: string }) => (
  <Link href={`/?q=${encodeURIComponent(children)}`} className="hover:underline">
    {children}
  </Link>
)

// People with the same role go on one line, as on Discogs
function byRole(credits: Credit[]): [string, string[]][] {
  const roles = new Map<string, string[]>()
  for (const { role, name } of credits) {
    const names = roles.get(role) ?? []
    if (!names.includes(name)) roles.set(role, [...names, name])
  }
  return [...roles]
}

const Names = ({ names }: { names: string[] }) =>
  names.map((n, i) => (
    <span key={n}>
      {i > 0 && ', '}
      <Name>{n}</Name>
    </span>
  ))

export function Credits({ release }: { release: Release }) {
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
              <Names names={names} />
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

export function SongCredits({ track }: { track: Track }) {
  return byRole((track.extraartists ?? []).filter((c) => !FEATURING.test(c.role)).map(creditOf)).map(([role, names]) => (
    <span key={role} className="mt-0.5 block text-xs text-stone-500">
      {role}{' '}
      <span className="text-stone-700 dark:text-stone-300">
        <Names names={names} />
      </span>
    </span>
  ))
}
