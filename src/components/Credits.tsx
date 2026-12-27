import { Fragment, useState } from 'react'
import { Link } from 'wouter'
import type { useOthersWith } from '../hooks/library'
import { discogsPage, plural } from '../lib/format'
import { creditsOf, withPage, type Named } from '../lib/contents'
import { joinArtists, joiner } from '../lib/library'
import type { Release, Track } from '../api/discogs/types'
import { List, Section } from './ui'

const FEW = 6 // roles shown before "Show all"

export type Others = ReturnType<typeof useOthersWith>

const onDiscogs = ({ name, page }: Named) =>
  (page && discogsPage(page)) ?? `https://www.discogs.com/search/?${new URLSearchParams({ q: name })}`

// After a name that's on other records in the collection, how many there are, which opens them. It's small,
// so what can be tapped reaches past it, but not into the next name.
function Count({ who, others }: { who: Named; others: Others }) {
  const n = others?.(who.name)
  if (!n) return null
  const says = `${plural(n, 'record')} in Collection`
  return (
    <Link
      href={`/?${new URLSearchParams({ q: who.name, exact: who.page ?? 'name' })}`}
      title={says}
      aria-label={`${who.name}, ${says}`}
      className="relative ml-0.5 align-super text-[0.7em] leading-none font-semibold text-accent-700 tabular-nums select-none after:absolute after:-inset-y-2.5 after:-right-3 after:-left-1.5 hover:underline dark:text-accent-400"
    >
      {n}
    </Link>
  )
}

const Name = ({ who, others }: { who: Named; others: Others }) => (
  <>
    <a href={onDiscogs(who)} target="_blank" rel="noopener" title="On Discogs" className="hover:underline">
      {who.name}
    </a>
    <Count who={who} others={others} />
  </>
)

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
            <div className="mt-0.5 text-sm break-words">
              <Names names={names} others={others} />
            </div>
          </li>
        ))}
      </List>
    </Section>
  )
}

// shown with the song itself, so left out of its credits ("Vocals [Featuring]")
const FEATURING = /\bfeaturing\b/i

// Who a song is by when it isn't simply the record's artist, with anyone featured. The names are plain
// here, so a tap meant for the page doesn't open Discogs.
export function SongBy({ track, artist, others }: { track: Track; artist: string; others: Others }) {
  const by = track.artists?.length && joinArtists(track.artists) !== artist ? track.artists : []
  const guests = (track.extraartists ?? []).filter((c) => FEATURING.test(c.role))
  if (!by.length && !guests.length) return null
  const show = (c: { id?: number; name: string }) => {
    const who = withPage({ ...c, role: '' })
    return (
      <>
        {who.name}
        <Count who={who} others={others} />
      </>
    )
  }
  return (
    <span className="block text-xs text-stone-500">
      {by.map((a, i) => (
        <Fragment key={i}>
          {show(a)}
          {i < by.length - 1 && joiner(a.join)}
        </Fragment>
      ))}
      {guests.length > 0 && (by.length ? ' feat. ' : 'Feat. ')}
      {guests.map((g, i) => (
        <Fragment key={i}>
          {i > 0 && ', '}
          {show(g)}
        </Fragment>
      ))}
    </span>
  )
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
