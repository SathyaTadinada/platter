import { Ban, CalendarRange, ChartLine, Disc3, ExternalLink, Heart, Link as LinkIcon, Settings, SquareCheckBig } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Redirect, useLocation } from 'wouter'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Cover } from '../components/Cover'
import { NoRecords } from '../components/NoRecords'
import { Menu } from '../components/Menu'
import { SortPill } from '../components/SortPill'
import { personError } from '../components/PersonRow'
import { copyText, toast } from '../components/Toaster'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { Button, Empty, IconButton, IconLink, Notice, Screen, SearchField, Section, Segmented, Spinner, useBack } from '../components/ui'
import { db } from '../db/db'
import { useSession } from '../hooks/session'
import { useStuckTabs } from '../hooks/useStuckTabs'
import { rememberPage, rememberTitle, savedPage } from '../lib/nav'
import { enqueueFromProfile, waitingInBatch } from '../lib/queue'
import { statusOf, whyNot, type ProfileHead } from '../lib/cloud'
import { useCloud } from '../hooks/cloud'
import { useHousehold } from '../hooks/household'
import type { SortKey } from '../lib/library'
import {
  arrangeShelf,
  instanceOf,
  recordFrom,
  SHELF_SORTS,
  type ProfileAbout,
  type ProfileItem,
  type ProfileStats,
  type ProfileYear,
} from '../lib/profile'
import type { Section as ProfileSection } from '../../worker/profile'
import { Tick } from './collection/RecordTiles'
import { AddSheet } from './profile/AddSheet'
import { discogsCollection, discogsUser } from '../lib/format'
import { ProfileHeader } from './profile/Header'
import { StatsView, YearView } from './profile/Summaries'
import { OwnRecords } from './profile/recordHref'

const LABELS: Record<ProfileSection, string> = { collection: 'Collection', wantlist: 'Wantlist', stats: 'Stats', year: 'Your year' }
// search and sort only show once a list is longer than a screen or so
const SHORT_LIST = 24

// pages: how many of the section's pages the rows came from. more: the last row's key, when there's
// another page after it
type Loaded = { section: ProfileSection; rows: { key: string; value: string }[]; pages: number; more: string | null }
// what coming back to a profile finds as it was left
type Kept = {
  head: ProfileHead
  section: ProfileSection | null
  loaded: Loaded | null
  text: string
  sort: SortKey
  reversed: boolean
}

// Stats go up even for an empty collection, with nothing in them to show
function nothingIn(section: ProfileSection, rows: Loaded['rows']) {
  if (!rows.length || section !== 'stats') return !rows.length
  const stats = JSON.parse(rows[0].value) as ProfileStats
  return !stats.records && !stats.mostPlayed.length
}

function NothingIn({ section, mine }: { section: ProfileSection; mine: boolean }) {
  if (section === 'stats') return <Empty icon={ChartLine} title="No stats yet" />
  if (section === 'year') return <Empty icon={CalendarRange} title="Nothing to look back on yet" />
  if (section === 'collection') return mine ? <NoRecords /> : <Empty icon={Disc3} title="No records yet" />
  return mine ? (
    <Empty icon={Heart} title="Nothing on your wantlist" text="Tap the heart on a record to add it here." />
  ) : (
    <Empty icon={Heart} title="Nothing on their wantlist" />
  )
}

// Someone's profile, as anyone with the link sees it: only the sections they switched on, and only
// what their devices published.
export function Profile({ username }: { username: string }) {
  const back = useBack('/')
  const [saved] = useState(() => savedPage<Kept>())
  const [head, setHead] = useState<ProfileHead | null>(saved?.head ?? null)
  const [missing, setMissing] = useState(false)
  const [section, setSection] = useState<ProfileSection | null>(saved?.section ?? null)
  // kept with the section they came from: right after switching tabs, the old section's rows are
  // still here, and a summary can't be drawn from a list of records
  const [loaded, setLoaded] = useState<Loaded | null>(saved?.loaded ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { session } = useSession()
  const cloud = useCloud()
  const { api, reader, who } = cloud
  const [unfollowing, setUnfollowing] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const { others, refresh } = useHousehold()
  const [, navigate] = useLocation()
  // records picked to add to your own collection, by their row; null when not picking
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [adding, setAdding] = useState<{ items: ProfileItem[]; owned: number; waiting: number } | null>(null)
  const [text, setText] = useState(saved?.text ?? '')
  const [sort, setSort] = useState<SortKey>(saved?.sort ?? 'added')
  const [reversed, setReversed] = useState(saved?.reversed ?? false)
  const tabs = useStuckTabs()

  useEffect(() => {
    if (head) rememberPage({ head, section, loaded, text, sort, reversed } satisfies Kept)
  }, [head, section, loaded, text, sort, reversed])

  const fetchHead = useCallback(
    () =>
      reader
        .profile(username)
        .then((h) => {
          setHead(h)
          setSection((now) => (now && h.sections.includes(now) ? now : (h.sections[0] ?? null)))
        })
        .catch((e) => {
          if (statusOf(e) === 404) setMissing(true)
          else if (!saved) setError(`Couldn’t load this profile. ${whyNot(e)}`)
        }),
    [reader, username, saved],
  )
  useEffect(() => {
    setPicked(null)
    setMissing(false)
    fetchHead()
  }, [fetchHead])

  const wanted = useRef(section)
  wanted.current = section
  const load = useCallback(
    async (after?: string) => {
      if (!section) return
      setLoading(true)
      setError(null)
      try {
        const page = await reader.profileRows(username, section, after)
        if (wanted.current !== section) return // another tab was picked meanwhile
        const next = page.more ? page.rows.at(-1)!.key : null
        setLoaded((old) =>
          after && old?.section === section
            ? { section, rows: [...old.rows, ...page.rows], pages: old.pages + 1, more: next }
            : { section, rows: page.rows, pages: 1, more: next },
        )
      } catch (e) {
        if (wanted.current !== section) return
        setError(`Couldn’t load ${after ? 'the rest' : 'this'}. ${whyNot(e)}`)
        if (statusOf(e) === 404) fetchHead() // it's changed who it's for, or gone
      } finally {
        if (wanted.current === section) setLoading(false)
      }
    },
    [reader, username, section, fetchHead],
  )

  // a list that was loaded further than its first page is left alone on the way back to it, since
  // starting it over would lose the place
  const keep = saved?.loaded && saved.loaded.pages > 1 ? saved.loaded.section : null
  const kept = useRef(keep)
  useEffect(() => {
    if (kept.current !== section) load()
  }, [load, section])

  function show(next: ProfileSection) {
    if (next === section) return tabs.toStart(true)
    kept.current = null
    setSection(next)
    setLoaded(null)
    setText('')
    setSort('added')
    setReversed(false)
    // from its start, with the tabs still pinned if they were
    tabs.toStart()
  }

  const rows = loaded && loaded.section === section ? loaded.rows : null
  const more = loaded && loaded.section === section ? loaded.more : null
  const records = useMemo(
    () =>
      rows && (section === 'collection' || section === 'wantlist')
        ? rows.map((r) => ({ key: r.key, item: JSON.parse(r.value) as ProfileItem }))
        : null,
    [rows, section],
  )
  const searching = text.trim() !== ''
  // searching or sorting needs every record, not just the pages loaded so far
  const wantAll = searching || sort !== 'added' || reversed
  const shown = useMemo(() => records && arrangeShelf(records, text, sort, reversed), [records, text, sort, reversed])
  const fetchingRest = Boolean(wantAll && records && more && !error)
  useEffect(() => {
    if (fetchingRest && !loading) load(more!)
  }, [fetchingRest, loading, load, more])

  if (missing) {
    // your own, from before it was made private or the account was deleted
    if (cloud.available && username.toLowerCase() === cloud.username.toLowerCase()) return <Redirect to="/account" replace />
    return (
      <Screen title="Profile" back={back} width="narrow">
        <Section>
          <Notice>Nobody by that name is sharing a profile.</Notice>
        </Section>
      </Screen>
    )
  }
  if (!head) {
    return (
      <Screen title="Profile" back={back} width={error ? 'narrow' : 'full'}>
        {error ? (
          <Section>
            <Notice tone="error">{error}</Notice>
            <Button variant="secondary" onClick={() => (setError(null), fetchHead())}>
              Try again
            </Button>
          </Section>
        ) : (
          <Spinner />
        )}
      </Screen>
    )
  }

  const about: ProfileAbout = head.about ? JSON.parse(head.about) : {}
  const mine = head.username === session?.username.toLowerCase()
  const demo = session?.kind === 'demo'
  // someone else's records can be picked out and added to yours
  const pickable = !!session && !mine && section === 'collection' && !!rows?.length
  const picking = pickable && picked
  const chosen = picking ? picked.size : 0
  // Select all picks what the search shows
  const allOn = Boolean(picking && shown?.length && shown.every((r) => picked.has(r.key)))

  async function review() {
    if (!rows || !picked) return
    const items = rows.filter((r) => picked.has(r.key)).map((r) => JSON.parse(r.value) as ProfileItem)
    const ids = new Set(items.map((i) => i.id))
    const have = new Set((await db.collection.toArray()).map((c) => c.releaseId))
    const queued = (await waitingInBatch()).releases
    const waiting = [...ids].filter((id) => queued.has(id)).length
    const owned = [...ids].filter((id) => have.has(id) && !queued.has(id)).length
    // nothing to decide, so no sheet to ask it in
    if (!owned && !waiting && !items.some((i) => i.copy)) {
      await enqueueFromProfile(items, head!.username)
      rememberTitle(head!.username)
      navigate('/batch')
      return
    }
    setAdding({ items, owned, waiting })
  }

  const canFollow = Boolean(api) && session?.kind !== 'demo' && !mine && head.relation !== undefined
  const following = head.relation?.following ?? 'none'
  async function attempt(task: () => Promise<unknown>) {
    try {
      await task()
    } catch (e) {
      toast(personError(e), { tone: 'error' })
    }
  }
  async function toggleFollow() {
    if (!api) return
    if (following === 'accepted') return setUnfollowing(true)
    await attempt(async () => {
      if (following === 'pending') await api.unfollow(head!.username)
      else await api.follow(head!.username)
      await fetchHead()
    })
  }

  const menu = canFollow && (
    <Menu
      label="More"
      items={[{ label: `Block ${head.username}`, icon: <Ban size={18} />, danger: true, onSelect: () => setBlocking(true) }]}
    />
  )

  const actions = picking ? (
    <>
      <button
        type="button"
        onClick={() =>
          setPicked((old) => {
            const next = new Set(old)
            for (const r of shown ?? []) {
              if (allOn) next.delete(r.key)
              else next.add(r.key)
            }
            return next
          })
        }
        className="rounded-lg px-2 py-1.5 text-sm font-medium"
      >
        {allOn ? 'Select none' : 'Select all'}
      </button>
      <button type="button" onClick={() => setPicked(null)} className="rounded-lg px-2 py-1.5 text-sm font-semibold">
        Done
      </button>
    </>
  ) : (
    <>
      {pickable && (
        <IconButton label="Select records" onClick={() => setPicked(new Set())}>
          <SquareCheckBig size={20} />
        </IconButton>
      )}
      {mine ? (
        <>
          {/* who sees it and what's on it; what it says about you is under Edit profile */}
          <IconLink label="Profile settings" href="/account">
            <Settings size={20} />
          </IconLink>
          {/* the demo's profile is only here, so its link would open nothing for anyone else */}
          {!demo && (
            <IconButton label="Copy link" onClick={() => copyText(location.href, 'Link copied')}>
              <LinkIcon size={20} />
            </IconButton>
          )}
        </>
      ) : (
        <IconLink label="Discogs profile" href={discogsUser(head.username)} external>
          <ExternalLink size={20} />
        </IconLink>
      )}
      {menu}
    </>
  )

  const page = (
    <Screen
      title={picking ? (chosen ? `${chosen} selected` : 'Select records') : 'Profile'}
      // someone opening a shared link without Platter has nowhere to go back to
      back={session ? back : undefined}
      width="wide"
      actions={actions}
    >
      <ProfileHeader
        head={head}
        about={about}
        who={mine ? who : undefined}
        mine={mine}
        follow={canFollow ? { state: following, onClick: toggleFollow } : undefined}
        onSaved={fetchHead}
      />
      {head.locked && (
        <Section>
          <Notice>Only followers can see this profile.</Notice>
        </Section>
      )}
      {unfollowing && (
        <ConfirmDialog
          title={`Unfollow ${head.username}?`}
          action="Unfollow"
          onConfirm={async () => {
            setUnfollowing(false)
            await attempt(async () => {
              await api!.unfollow(head.username)
              await fetchHead()
            })
          }}
          onCancel={() => setUnfollowing(false)}
        />
      )}
      {blocking && (
        <ConfirmDialog
          title={`Block ${head.username}?`}
          action="Block"
          onConfirm={async () => {
            setBlocking(false)
            await attempt(async () => {
              await api!.block(head.username)
              refresh().catch(() => {})
              back()
            })
          }}
          onCancel={() => setBlocking(false)}
        >
          They’ll stop following you and can’t follow you again.
          {others.some((m) => m.username === head.username.toLowerCase()) && ' You’ll also leave the household you share.'}
        </ConfirmDialog>
      )}

      {head.sections.length > 1 && section && (
        <>
          <div ref={tabs.start} aria-hidden />
          {/* pinned under the header once it's reached, looking like part of it: the strip behind runs
              the width of the page and covers the header's own line */}
          <div
            className={`sticky top-[calc(var(--header-inset,env(safe-area-inset-top))+3.5rem)] z-10 mb-3 py-3 lg:top-[calc(var(--header-inset,env(safe-area-inset-top))+4rem)] ${
              tabs.stuck
                ? 'before:absolute before:inset-y-0 before:-inset-x-[100vw] before:-z-10 before:border-b before:border-stone-200/70 before:bg-stone-50 dark:before:border-stone-800/70 dark:before:bg-stone-950'
                : ''
            }`}
          >
            <Segmented
              label="What to show"
              options={head.sections.map((s) => ({ value: s, label: LABELS[s] }))}
              value={section}
              onChange={show}
            />
          </div>
        </>
      )}

      {!head.locked && section && (
        // tall enough that the tabs can stay pinned over a short list, or one still loading
        <div className={head.sections.length > 1 ? 'min-h-[calc(100cqh-10rem)]' : ''}>
          {/* with tabs above, they already say which section this is */}
          <Section title={section && head.sections.length === 1 ? LABELS[section] : undefined}>
            {error && <Notice tone="error">{error}</Notice>}
            {!rows ? (
              loading ? (
                <Spinner />
              ) : (
                error && (
                  <Button variant="secondary" onClick={() => load()}>
                    Try again
                  </Button>
                )
              )
            ) : nothingIn(section, rows) ? (
              <NothingIn section={section} mine={mine} />
            ) : section === 'stats' ? (
              <StatsView stats={JSON.parse(rows[0].value) as ProfileStats} />
            ) : section === 'year' ? (
              <YearView years={rows.map((r) => JSON.parse(r.value) as ProfileYear)} />
            ) : (
              <>
                {(rows.length > SHORT_LIST || more) && (
                  <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <SearchField
                      className="sm:w-80"
                      label={`Search ${head.username}’s ${LABELS[section].toLowerCase()}`}
                      placeholder="Search artist, title, label…"
                      value={text}
                      onChange={setText}
                    />
                    <div className="flex items-center gap-2">
                      <SortPill sorts={SHELF_SORTS} sort={sort} reversed={reversed} onChange={(s, r) => (setSort(s), setReversed(r))} />
                      <span className="ml-auto text-sm text-stone-500 tabular-nums sm:ml-2">
                        {fetchingRest ? (
                          <span
                            role="status"
                            aria-label="Loading"
                            className="block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
                          />
                        ) : (
                          !more && (searching ? `${shown!.length} of ${rows.length}` : rows.length)
                        )}
                      </span>
                    </div>
                  </div>
                )}
                {!shown!.length && !fetchingRest && (
                  <Empty
                    title="No matches"
                    actions={
                      <Button variant="secondary" onClick={() => setText('')}>
                        Clear search
                      </Button>
                    }
                  />
                )}
                {/* the same tiles as the collection grid; each opens the release, which says if you have it, or
                    with their copy on it when they show one */}
                <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {shown!.map(({ key, item: r }) => {
                    const on = Boolean(picking && picked.has(key))
                    const tile = (
                      <>
                        <div className="relative">
                          <Cover
                            item={r}
                            className={`aspect-square w-full rounded-xl shadow-sm ring-1 ring-black/5 group-active:scale-[0.98] ${on ? 'opacity-70 ring-4 ring-accent' : ''}`}
                          />
                          {picking && (
                            <span className="absolute top-2 right-2">
                              <Tick on={on} />
                            </span>
                          )}
                        </div>
                        <p className="mt-2 truncate text-sm font-semibold">{r.title}</p>
                        <p className="truncate text-sm text-stone-500">{r.artist}</p>
                      </>
                    )
                    return (
                      <li key={key} className="min-w-0">
                        {picking ? (
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() =>
                              setPicked((old) => {
                                const next = new Set(old)
                                if (next.has(key)) next.delete(key)
                                else next.add(key)
                                return next
                              })
                            }
                            className="group block w-full text-left"
                          >
                            {tile}
                          </button>
                        ) : (
                          // your own records open as yours, not as someone's copy
                          <Link
                            href={mine && section === 'collection' ? `/collection/${instanceOf(key)}` : recordFrom(r, head.username, key)}
                            className="group block"
                          >
                            {tile}
                          </Link>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {more && !fetchingRest && (
                  <Button variant="secondary" className="mt-4 w-full" disabled={loading} onClick={() => load(more)}>
                    {loading ? 'Loading…' : 'Show more'}
                  </Button>
                )}
              </>
            )}
            <p className="mt-4">
              <DiscogsCredit url={discogsCollection(head.username)} />
            </p>
          </Section>
        </div>
      )}
      {chosen > 0 && (
        <div className="sticky bottom-3 z-10 mt-4">
          <div className="mx-auto max-w-lg rounded-2xl bg-white p-3 shadow-xl ring-1 ring-stone-200 sm:w-fit sm:p-2 dark:bg-stone-900 dark:ring-stone-700">
            <Button className="w-full sm:min-h-10 sm:px-3.5 sm:text-sm" onClick={review}>
              Add to my collection
            </Button>
          </div>
        </div>
      )}
      {adding && (
        <AddSheet
          picked={adding.items}
          owned={adding.owned}
          waiting={adding.waiting}
          from={head.username}
          // Batch's Back button should name the profile, not the selection
          onAdded={() => rememberTitle(head.username)}
          onClose={() => setAdding(null)}
        />
      )}
    </Screen>
  )
  // your own records open as yours
  return mine ? <OwnRecords>{page}</OwnRecords> : page
}
