import { Ban, CalendarRange, ChartLine, Disc3, ExternalLink, Heart, Link as LinkIcon, Settings, SquareCheckBig } from 'lucide-react'
import { useState } from 'react'
import { Redirect } from 'wouter'
import { NoRecords } from '../components/NoRecords'
import { Menu } from '../components/Menu'
import { SelectActions } from '../components/SelectActions'
import { copyText } from '../components/Toaster'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { Button, Empty, floatingBar, IconButton, IconLink, Notice, Screen, Section, Segmented, Spinner, useBack } from '../components/ui'
import { useSession } from '../hooks/session'
import { useStuckTabs } from '../hooks/useStuckTabs'
import { rememberTitle } from '../lib/nav'
import { useAddTheirs } from '../components/AddTheirs'
import { useCloud } from '../hooks/cloud'
import { instanceOf, recordFrom, type ProfileAbout, type ProfileItem, type ProfileStats, type ProfileYear } from '../lib/profile'
import type { Section as ProfileSection } from '../../worker/profile'
import { discogsCollection, discogsUser } from '../lib/format'
import { ProfileHeader } from './profile/Header'
import { StatsView, YearView } from './profile/Summaries'
import { OwnRecords } from './profile/recordHref'
import { Shelf } from './profile/Shelf'
import { useFollow } from './profile/useFollow'
import { GiftBar, giftOn } from './profile/GiftControls'
import { useGifts } from './profile/useGifts'
import { usePublished, type Row } from './profile/usePublished'

const LABELS: Record<ProfileSection, string> = { collection: 'Collection', wantlist: 'Wantlist', stats: 'Stats', year: 'Your year' }

// Stats go up even for an empty collection, with nothing in them to show
function nothingIn(section: ProfileSection, rows: Row[]) {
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
  const published = usePublished(username)
  const { head, missing, error, section, rows, records, loading } = published
  const { session } = useSession()
  const cloud = useCloud()
  const following = useFollow(head, { onChange: published.loadHead, onBlocked: back })
  const reserving = useGifts(username, published)
  const tabs = useStuckTabs()

  // records picked to add to your own collection, by their row; null when not picking
  const [picked, setPicked] = useState<Set<string> | null>(null)
  // Batch's Back button should name the profile, not the selection
  const theirs = useAddTheirs(() => rememberTitle(head!.username))

  function show(next: ProfileSection) {
    if (next === section) {
      if (!tabs.toStart(true)) published.setOrder({ ...published.order, text: '' })
      return
    }
    published.show(next)
    // from its start, with the tabs still pinned if they were
    tabs.toStart()
  }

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
            <Button variant="secondary" onClick={published.retry}>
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
  const giftable = head.gifts && !mine && section === 'wantlist' && !!rows?.length
  // someone else's records can be picked out and added to yours
  const pickable = !!session && !mine && section === 'collection' && !!rows?.length
  const picking = pickable && picked
  const chosen = picking ? picking.size : 0
  // Select all picks what the search shows
  const allOn = Boolean(picking && records.length && records.every((r) => picking.has(r.key)))
  function pickAll() {
    const next = new Set(picked)
    for (const r of records) {
      if (allOn) next.delete(r.key)
      else next.add(r.key)
    }
    setPicked(next)
  }
  const pick = (key: string) =>
    setPicked((old) => {
      const next = new Set(old)
      if (!next.delete(key)) next.add(key)
      return next
    })

  async function review() {
    if (!rows || !picked) return
    const items = rows.filter((r) => picked.has(r.key)).map((r) => ({ ...(JSON.parse(r.value) as ProfileItem), from: head!.username }))
    await theirs.add(items)
  }

  const canFollow = Boolean(cloud.api) && !demo && !mine && head.relation !== undefined

  const actions = picking ? (
    <SelectActions allOn={allOn} onAll={pickAll} onDone={() => setPicked(null)} />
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
      {canFollow && (
        <Menu
          label="More"
          items={[{ label: `Block ${head.username}`, icon: <Ban size={18} />, danger: true, onSelect: following.askToBlock }]}
        />
      )}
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
        who={mine ? cloud.who : undefined}
        mine={mine}
        follow={canFollow ? { state: following.state, onClick: following.toggle } : undefined}
        onSaved={published.loadHead}
      />
      {head.locked && (
        <Section>
          <Notice>Only followers can see this profile.</Notice>
        </Section>
      )}
      {following.dialogs}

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
            {giftable && <GiftBar username={head.username} reserving={reserving} />}
            {!rows ? (
              loading ? (
                <Spinner />
              ) : (
                error && (
                  <Button variant="secondary" onClick={() => published.load()}>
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
              <Shelf
                extras={giftable ? ({ key, item }) => giftOn(reserving, key, item) : undefined}
                published={published}
                searchLabel={`Search ${head.username}’s ${LABELS[section].toLowerCase()}`}
                // yours open as your own record, and theirs as the release, with their copy on it when they show one
                hrefOf={({ key, item }) =>
                  mine && section === 'collection' ? `/collection/${instanceOf(key)}` : recordFrom(item, head.username, key)
                }
                picked={picking || null}
                onPick={pick}
              />
            )}
            <p className="mt-4">
              <DiscogsCredit url={discogsCollection(head.username)} />
            </p>
          </Section>
        </div>
      )}
      {chosen > 0 && (
        <div className="sticky bottom-3 z-10 mt-4">
          <div className={`${floatingBar} sm:w-fit sm:p-2`}>
            <Button className="w-full sm:min-h-10 sm:px-3.5 sm:text-sm" onClick={review}>
              Add to my collection
            </Button>
          </div>
        </div>
      )}
      {theirs.sheet}
    </Screen>
  )
  // your own records open as yours
  return mine ? <OwnRecords>{page}</OwnRecords> : page
}
