import { Check, Copy, Heart, House, Plus } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { getOwnedInstances, getRelease } from '../api/discogs/endpoints'
import { AddForm, type Added } from '../components/AddForm'
import { HouseholdCopies } from '../components/HouseholdCopies'
import { HousemateCopy } from '../components/HousemateCopy'
import { MarketPrice } from '../components/MarketPrice'
import { PlayButton } from '../components/PlayButton'
import { RecordLayout, YourCopies } from '../components/RecordLayout'
import { ShareButton } from '../components/ShareButton'
import { toast } from '../components/Toaster'
import { IconButton, Notice, Screen, Section, Spinner, useBack } from '../components/ui'
import { db } from '../db/db'
import { useKept } from '../db/kept'
import { useHousehold } from '../hooks/household'
import { useCopies, useWanted } from '../hooks/library'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { sentences } from '../lib/format'
import { wantFromRelease } from '../lib/items'
import { editWant, sendUnsent } from '../lib/unsent'
import { factsOf } from './release/facts'
import { ActionPill, OwnedPill } from './release/Pills'
import { TheirCopy, useTheirCopy } from './release/TheirCopy'

// A Discogs release you looked up: everything the record page shows, plus adding it
export function Release({ id }: { id: string }) {
  const releaseId = Number(id)
  const { client, username } = useSignedIn()
  const back = useBack('/search')
  const release = useAsync(() => getRelease(client, releaseId, { photos: true }), [client, releaseId], `release ${releaseId}`)
  const published = useTheirCopy(Number(id))
  const [, navigate] = useLocation()
  const search = new URLSearchParams(useSearch())
  const fromScan = search.has('scan')
  // looking through someone's records isn't the same as adding them, so from a profile the form is
  // a tap away in a sheet, the same as adding several of theirs
  const fromProfile = search.has('from')
  // a housemate's, opened from Collection. What they share is here already, so it shows at once.
  const { items: theirItems } = useHousehold()
  const home = search.get('home')
  const copyId = Number(search.get('copy'))
  const theirs = home ? theirItems.find((i) => i.owner === home && i.instanceId === copyId && i.releaseId === releaseId) : undefined
  const shared = useKept(
    `theirs ${home} ${copyId}`,
    async () => (home && copyId ? (await db.housemates.get([home, copyId]))?.copy : undefined),
    [home, copyId],
  )
  const [adding, setAdding] = useState(false)
  const [copying, setCopying] = useState(false)

  const r = release.data
  const own = useCopies(releaseId, r?.master_id)
  const wanted = useWanted(releaseId)
  // the local index might be a few hours old; check this one live too
  const live = useAsync(() => getOwnedInstances(client, username, releaseId).catch(() => null), [releaseId], `live ${releaseId}`)
  const copyCount = Math.max(own?.copies.length ?? 0, live.data?.releases.length ?? 0)

  // yours to copy their details onto, when it's clear which
  const mine = own?.copies.length === 1 ? own.copies[0] : undefined

  async function toggleWant() {
    if (!r) return
    // as it is now, since a quick second tap comes before the heart has changed
    const before = await db.wants.get(releaseId)
    const want = before ?? wantFromRelease(r)
    const on = !before
    await editWant(want, on)
    void sendUnsent()
    if (on) toast('Added to your wantlist', { tone: 'success' })
    else
      toast(`Took ${r.title} off your wantlist`, {
        action: { label: 'Undo', onClick: () => void editWant(want, true).then(sendUnsent) },
      })
  }

  const their = theirs && shared ? { owner: theirs.owner!, copy: shared } : published
  // looking at someone's copy, rather than for a record to add
  const someones = fromProfile || Boolean(theirs)

  if (release.loading && !r && !theirs) {
    return (
      <Screen title="" back={back} width="full">
        <Spinner />
      </Screen>
    )
  }
  const facts = factsOf(r, theirs)
  if (!facts) {
    return (
      <Screen title="Release" back={back}>
        <Notice tone="error">{release.error?.message ?? 'Couldn’t load this release.'}</Notice>
      </Screen>
    )
  }

  const { title, artist, url } = facts
  const cover = theirs ?? { cover: r!.images?.[0]?.uri, thumb: r!.images?.[0]?.uri150 ?? r!.thumb }
  const line = (parts: unknown[] | undefined) => parts?.filter(Boolean).join(' · ')

  // once it's yours, this becomes your record's own page, in place
  function added(a: Added) {
    toast(a.problems.length ? `Added to ${a.folder}. Some details didn’t save: ${sentences(a.problems)}` : `Added to ${a.folder}`, {
      tone: a.problems.length ? 'error' : 'success',
      // straight back to the camera, for someone going through a stack of records
      action: fromScan ? { label: 'Scan next', onClick: () => navigate('/scan') } : undefined,
    })
    navigate(`/collection/${a.instanceId}`, { replace: true })
  }

  return (
    <Screen
      title={title}
      back={back}
      width="wide"
      backdrop={cover.cover ?? cover.thumb}
      actions={
        <>
          <IconButton label={wanted ? 'Remove from wantlist' : 'Add to wantlist'} aria-pressed={wanted} disabled={!r} onClick={toggleWant}>
            <Heart size={20} className={wanted ? 'fill-current text-red-500' : ''} />
          </IconButton>
          <ShareButton label="Share the Discogs link" url={url} title={`${artist} – ${title}`} />
        </>
      }
    >
      <RecordLayout
        releaseId={releaseId}
        release={r}
        loading={release.loading}
        cover={cover}
        title={title}
        artist={artist}
        details={[line(facts.label), line(facts.where), facts.format]}
        tags={facts.tags.map((label) => ({ label }))}
        extra={
          <>
            {(copyCount > 0 || someones) && (
              <div className="flex flex-wrap items-center gap-2">
                {theirs ? (
                  <OwnedPill icon={House}>{copyCount ? `You and ${theirs.owner} have this` : `${theirs.owner} has this`}</OwnedPill>
                ) : (
                  copyCount > 0 && <OwnedPill icon={Check}>{copyCount > 1 ? `You own ${copyCount} copies` : 'You own this'}</OwnedPill>
                )}
                {/* there when wanted, beside the record, rather than a form in the way of their copy */}
                {theirs && mine && shared && (
                  <ActionPill icon={Copy} onClick={() => setCopying(true)}>
                    Copy details to mine
                  </ActionPill>
                )}
                {/* one you both have isn't there to be added again */}
                {someones && r && !(theirs && copyCount) && (
                  // stands out from the tags and listen links around it, unless you already have the record or can play it at home
                  <ActionPill icon={Plus} onClick={() => setAdding(true)} strong={!copyCount && !theirs}>
                    {copyCount ? 'Add another copy' : 'Add to my collection'}
                  </ActionPill>
                )}
              </div>
            )}
            {theirs && <PlayButton item={theirs} tracklist={r && (r.tracklist ?? [])} failed={Boolean(release.error)} />}
          </>
        }
        url={url}
      >
        {/* opened from someone's profile, their copy first */}
        {their && (
          <TheirCopy {...their} link={theirs && { label: 'All their records', href: `/?whose=${encodeURIComponent(their.owner)}` }} />
        )}
        <YourCopies
          title="In your collection"
          items={[...(own?.copies ?? []), ...(own?.pressings ?? [])]}
          releaseId={releaseId}
          same="This pressing"
        />
        <HouseholdCopies releaseId={releaseId} masterId={r?.master_id ?? theirs?.masterId} except={theirs?.instanceId} />
        {!someones && r && (
          <Section title={copyCount ? 'Add another copy' : 'Add to your collection'}>
            <AddForm release={r} onAdded={added} />
          </Section>
        )}
        {copying && theirs && mine && (
          <HousemateCopy owner={theirs.owner!} copyId={theirs.instanceId} mine={mine} onClose={() => setCopying(false)} />
        )}
        {adding && r && (
          <AddForm
            release={r}
            onAdded={added}
            their={their ?? undefined}
            sheet={{ title: copyCount ? 'Add another copy' : 'Add to my collection', onClose: () => setAdding(false) }}
          />
        )}
        <Section title="Market">
          {facts.digital ? (
            <p className="px-1 text-sm text-stone-500">Digital releases can’t be sold on Discogs.</p>
          ) : (
            <MarketPrice releaseId={releaseId} />
          )}
        </Section>
      </RecordLayout>
    </Screen>
  )
}
