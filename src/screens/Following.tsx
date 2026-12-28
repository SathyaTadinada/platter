import { useCallback, useEffect, useState } from 'react'
import { Redirect } from 'wouter'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { RecordRow } from '../components/stats'
import { listClass, Button, Notice, Screen, Section, Spinner, useBack } from '../components/ui'
import { useCloud } from '../hooks/cloud'
import { whyNot } from '../lib/cloudApi'
import { addedAt, recordFrom, type ProfileItem } from '../lib/profile'
import { rememberPage, savedPage } from '../lib/nav'
import { dayAgo } from '../lib/time'

type Added = { username: string; key: string; item: ProfileItem }
type Kept = { added: Added[]; more: string | null }

// What the people you follow added most recently, newest first, from what their profiles publish
export function Following() {
  const { api } = useCloud()
  const back = useBack('/search?who=1')
  // coming back from a record finds the list as it was left, however much of it was loaded
  const [saved] = useState(() => savedPage<Kept>())
  const [added, setAdded] = useState<Added[] | null>(saved?.added ?? null)
  const [more, setMore] = useState<string | null>(saved?.more ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (after?: string) => {
      if (!api) return
      setLoading(true)
      setError(null)
      try {
        const page = await api.feed(after)
        const rows = page.items.map((i) => ({ username: i.username, key: i.key, item: JSON.parse(i.value) as ProfileItem }))
        setAdded((old) => (after ? [...(old ?? []), ...rows] : rows))
        setMore(page.more ? page.items.at(-1)!.key : null)
      } catch (e) {
        setError(whyNot(e))
      } finally {
        setLoading(false)
      }
    },
    [api],
  )
  useEffect(() => {
    if (!saved) load()
  }, [load, saved])
  useEffect(() => {
    if (added) rememberPage({ added, more } satisfies Kept)
  }, [added, more])

  if (!api) return <Redirect to="/search?who=1" replace />

  return (
    <Screen title="New from people you follow" back={back} width={added ? 'narrow' : 'full'}>
      {error && <Notice tone="error">Couldn’t load this. {error}</Notice>}
      {!added ? (
        !error && <Spinner />
      ) : !added.length ? (
        <Notice>Nothing yet.</Notice>
      ) : (
        <Section>
          <ul className={listClass}>
            {added.map(({ username, key, item }) => (
              <li key={`${username}:${key}`}>
                <RecordRow
                  item={{ instanceId: item.id, title: item.title, artist: item.artist, thumb: item.thumb, cover: item.cover }}
                  href={recordFrom(item, username, key)}
                  detail={`${item.artist} · ${username}`}
                >
                  <span className="text-sm text-stone-500 tabular-nums">{dayAgo(addedAt(key))}</span>
                </RecordRow>
              </li>
            ))}
          </ul>
          {more && (
            <Button variant="secondary" className="w-full" disabled={loading} onClick={() => load(more)}>
              {loading ? 'Loading…' : 'Show more'}
            </Button>
          )}
          <p>
            <DiscogsCredit />
          </p>
        </Section>
      )}
    </Screen>
  )
}
