import { useEffect, useState } from 'react'
import { FollowButton, PersonRow, recordCount, type FollowState } from '../../components/PersonRow'
import { DiscogsCredit } from '../../components/ReleaseCardView'
import { List, Notice, SearchField, Section, Spinner } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { whyNot, type Found, type Person } from '../../lib/cloudApi'
import { rememberPage, savedPage } from '../../lib/nav'
import { timeAgo } from '../../lib/time'
import { NewFromFollowing } from './NewFromFollowing'

type Kept = { q: string; following: Person[] | null; found: Found[] | null }

const TYPING = 250

const detailOf = (about: string | null, publishedAt: number | null) => {
  const parts = [recordCount(about), publishedAt && `updated ${timeAgo(publishedAt)}`].filter(Boolean) as string[]
  const line = parts.join(' · ')
  return line && line.charAt(0).toUpperCase() + line.slice(1)
}

// Finding someone by their Discogs username, from the first letter. Nobody is listed until
// something is typed, so a profile is only ever found by someone looking for it. With nothing
// typed: what the people you follow added, and who they are. On wide screens the people you follow
// stay on the right while you search.
export function People() {
  const { api, reader, username: me } = useCloud()
  // coming back from a profile finds the search as it was left
  const [saved] = useState(() => savedPage<Kept>())
  const [q, setQ] = useState(saved?.q ?? '')
  const [following, setFollowing] = useState<Person[] | null>(saved?.following ?? null)
  useEffect(() => {
    if (!api) return
    api
      .follows()
      .then((f) => setFollowing(f.following.filter((p) => p.status !== 'pending')))
      .catch(() => {})
  }, [api])
  const [found, setFound] = useState<Found[] | null>(saved?.found ?? null)
  const [error, setError] = useState<string | null>(null)
  // follows and unfollows made from the results, over what the search said
  const [states, setStates] = useState<Record<string, FollowState>>({})
  const asked = q.trim()
  useEffect(() => rememberPage({ q, following, found } satisfies Kept), [q, following, found])

  useEffect(() => {
    if (!asked) {
      setFound(null)
      setError(null)
      return
    }
    let dropped = false
    const t = setTimeout(() => {
      reader
        .searchProfiles(asked)
        .then((r) => {
          if (dropped) return
          setFound(r.found)
          setError(null)
        })
        .catch((e) => !dropped && setError(whyNot(e)))
    }, TYPING)
    return () => {
      dropped = true
      clearTimeout(t)
    }
  }, [reader, asked])

  const followingList = following?.length ? (
    <Section title="Following">
      <List>
        {following.map((p) => (
          <PersonRow key={p.username} username={p.username} about={p.about} detail={recordCount(p.about)} />
        ))}
      </List>
    </Section>
  ) : null

  return (
    <>
      <div>
        {/* a search, not a form to fill in: Safari offers contacts to any field that mentions a
            name, and password managers anything near "username" */}
        <SearchField
          tall
          className="mb-6"
          label="Search people"
          placeholder="Search people"
          value={q}
          onChange={setQ}
          id="people-search"
          data-tab-focus
          role="searchbox"
          enterKeyHint="search"
          data-1p-ignore
          data-lpignore="true"
          data-bwignore
          data-form-type="other"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={100}
        />

        {asked &&
          (error ? (
            <Notice tone="error">Couldn’t search. {error}</Notice>
          ) : !found ? (
            <Spinner />
          ) : !found.length ? (
            <Notice>Nobody by that name is sharing a profile.</Notice>
          ) : (
            <Section>
              <List>
                {found.map((p) => {
                  const state = states[p.username] ?? p.following
                  return (
                    <PersonRow
                      key={p.username}
                      username={p.username}
                      about={p.about}
                      detail={detailOf(p.about, p.publishedAt)}
                      action={
                        state && p.username !== me.toLowerCase() ? (
                          <FollowButton
                            username={p.username}
                            state={state}
                            onChange={(next) => setStates((s) => ({ ...s, [p.username]: next }))}
                          />
                        ) : undefined
                      }
                    />
                  )
                })}
              </List>
              <p>
                <DiscogsCredit />
              </p>
            </Section>
          ))}

        {/* kept, not remade, while searching, so clearing the search puts it straight back */}
        <div className={asked ? 'hidden' : ''}>
          <NewFromFollowing />
          <div className="xl:hidden">{followingList}</div>
        </div>
      </div>
      <div className="hidden xl:block">{followingList}</div>
    </>
  )
}
