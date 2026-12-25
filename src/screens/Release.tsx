import { useLiveQuery } from 'dexie-react-hooks'
import { Check, Heart, House, Plus } from 'lucide-react'
import { useState } from 'react'
import { useLocation, useSearch } from 'wouter'
import { addWant, getOwnedInstances, getRelease, removeWant } from '../api/discogs/endpoints'
import { AddForm, type Added } from '../components/AddForm'
import { HouseholdCopies } from '../components/HouseholdCopies'
import { MarketPrice } from '../components/MarketPrice'
import { PlayButton } from '../components/PlayButton'
import { RecordLayout, YourCopies } from '../components/RecordLayout'
import { ShareButton } from '../components/ShareButton'
import { toast } from '../components/Toaster'
import { IconButton, Notice, Screen, Section, Spinner, useBack } from '../components/ui'
import { db } from '../db/db'
import { useHousehold } from '../hooks/household'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { cleanLabel, discogsUrl, sentences } from '../lib/format'
import { joinArtists, wantFromRelease } from '../lib/library'
import { TheirCopy, useTheirCopy } from './release/TheirCopy'

// A Discogs release you looked up: everything the record page shows, plus adding it
export function Release({ id }: { id: string }) {
  const releaseId = Number(id)
  const { client, username } = useSignedIn()
  const back = useBack('/search')
  const release = useAsync(() => getRelease(client, releaseId, { photos: true }), [client, releaseId])
  const [wantBusy, setWantBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
  const shared = useLiveQuery(async () => (home && copyId ? (await db.housemates.get([home, copyId]))?.copy : undefined), [home, copyId])
  const [adding, setAdding] = useState(false)

  const r = release.data
  const own = useLiveQuery(async () => {
    const copies = await db.collection.where('releaseId').equals(releaseId).toArray()
    const pressings = r?.master_id
      ? (await db.collection.where('masterId').equals(r.master_id).toArray()).filter((p) => p.releaseId !== releaseId)
      : []
    const wanted = Boolean(await db.wants.get(releaseId))
    return { copies, pressings, wanted }
  }, [releaseId, r?.master_id])
  // the local index might be a few hours old; check this one live too
  const live = useAsync(() => getOwnedInstances(client, username, releaseId).catch(() => null), [releaseId])
  const copyCount = Math.max(own?.copies.length ?? 0, live.data?.releases.length ?? 0)

  async function toggleWant() {
    if (!r) return
    setWantBusy(true)
    setError(null)
    try {
      if (own?.wanted) {
        await removeWant(client, username, releaseId)
        await db.wants.delete(releaseId)
        toast(`Took ${r.title} off your wantlist`, {
          action: {
            label: 'Undo',
            onClick: () =>
              addWant(client, username, releaseId)
                .then(() => db.wants.put(wantFromRelease(r)))
                .catch((e) => toast((e as Error).message, { tone: 'error' })),
          },
        })
      } else {
        await addWant(client, username, releaseId)
        await db.wants.put(wantFromRelease(r))
        toast('Added to your wantlist', { tone: 'success' })
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWantBusy(false)
    }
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
  if (!r && !theirs) {
    return (
      <Screen title="Release" back={back}>
        <Notice tone="error">{release.error?.message ?? 'Couldn’t load this release.'}</Notice>
      </Screen>
    )
  }

  const item = theirs ?? { cover: r!.images?.[0]?.uri, thumb: r!.images?.[0]?.uri150 ?? r!.thumb }
  const title = r?.title ?? theirs!.title
  const artist = r ? joinArtists(r.artists) : theirs!.artist
  const url = discogsUrl(r?.uri ?? `/release/${releaseId}`)
  const label = r ? r.labels?.[0] && { ...r.labels[0], name: cleanLabel(r.labels[0].name) } : { name: theirs!.label, catno: theirs!.catno }
  const digital = (r?.formats ?? []).length > 0 && r!.formats.every((f) => f.name === 'File')
  const where = [r?.country, r?.released?.slice(0, 4) || r?.year || theirs?.year || null].filter(Boolean).join(' · ')
  const formats = r?.formats
    ?.map((f) =>
      [f.qty && Number(f.qty) > 1 ? `${f.qty}× ${f.name}` : f.name, ...(f.descriptions ?? []), f.text].filter(Boolean).join(', '),
    )
    .join(' + ')
  const format = formats ?? theirs?.format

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
      backdrop={item.cover ?? item.thumb}
      actions={
        <>
          <IconButton
            label={own?.wanted ? 'Remove from wantlist' : 'Add to wantlist'}
            aria-pressed={own?.wanted}
            disabled={wantBusy || !r}
            onClick={toggleWant}
          >
            <Heart size={20} className={own?.wanted ? 'fill-current text-red-500' : ''} />
          </IconButton>
          <ShareButton url={url} title={`${artist} – ${title}`} />
        </>
      }
    >
      <RecordLayout
        releaseId={releaseId}
        release={r}
        loading={release.loading}
        cover={item}
        title={title}
        artist={artist}
        details={[label && [label.name, label.catno !== 'none' && label.catno].filter(Boolean).join(' · '), where, format]}
        tags={[...((r ?? theirs!).genres ?? []), ...((r ?? theirs!).styles ?? [])].map((g) => ({ label: g }))}
        extra={
          <>
            {(copyCount > 0 || someones) && (
              <div className="flex flex-wrap items-center gap-2">
                {theirs && (
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-100 px-3 py-1.5 text-sm font-medium text-accent-700 dark:bg-accent/20 dark:text-accent">
                    <House size={16} aria-hidden />
                    {theirs.owner} has this
                  </p>
                )}
                {copyCount > 0 && (
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-accent-100 px-3 py-1.5 text-sm font-medium text-accent-700 dark:bg-accent/20 dark:text-accent">
                    <Check size={16} aria-hidden />
                    {copyCount > 1 ? `You own ${copyCount} copies` : 'You own this'}
                  </p>
                )}
                {/* there when wanted, beside the record, rather than a form in the way of their copy */}
                {someones && r && (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    // stands out from the tags and listen links around it, unless you already have the record or can play it at home
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ${
                      copyCount || theirs
                        ? 'bg-stone-900/5 hover:bg-stone-900/10 dark:bg-white/10 dark:hover:bg-white/15'
                        : 'bg-stone-900 text-white hover:opacity-90 active:opacity-80 dark:bg-accent dark:text-accent-fg'
                    }`}
                  >
                    <Plus size={16} aria-hidden />
                    {copyCount ? 'Add another copy' : 'Add to my collection'}
                  </button>
                )}
              </div>
            )}
            {theirs && <PlayButton item={theirs} tracklist={r?.tracklist} />}
          </>
        }
        error={error}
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
        {adding && r && (
          <AddForm
            release={r}
            onAdded={added}
            their={their ?? undefined}
            sheet={{ title: copyCount ? 'Add another copy' : 'Add to my collection', onClose: () => setAdding(false) }}
          />
        )}
        <Section title="Market">
          {digital ? (
            <p className="px-1 text-sm text-stone-500">Digital releases can’t be sold on Discogs.</p>
          ) : (
            <MarketPrice releaseId={releaseId} />
          )}
        </Section>
      </RecordLayout>
    </Screen>
  )
}
