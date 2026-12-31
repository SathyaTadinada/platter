import { ArrowUpRight, Cake, Clock, Dices, Disc3, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { getRelease, savedRelease } from '../../api/discogs/endpoints'
import type { Release } from '../../api/discogs/types'
import { Cover } from '../../components/Cover'
import { Menu, MenuArrow } from '../../components/Menu'
import { SidesMenu } from '../../components/PlayButton'
import { Sheet } from '../../components/Sheet'
import { toast } from '../../components/Toaster'
import { Button } from '../../components/ui'
import type { LibraryItem } from '../../db/db'
import { useCollectionMeta } from '../../hooks/useCollectionMeta'
import { turning } from '../../lib/anniversaries'
import { guestsNow, openGuests, parseGuests, showGuests } from '../../lib/guests'
import { recordHref } from '../../lib/household'
import { yearOf } from '../../lib/library'
import { useCloud } from '../../hooks/cloud'
import { useListening, useLogPlay } from '../../hooks/plays'
import { useSignedIn } from '../../hooks/session'
import { whyNot } from '../../lib/cloudApi'
import { pickToPlay, type PlayedSides, type Shuffle } from '../../lib/plays'
import { readChoice, writePref } from '../../lib/prefs'
import { hasSides } from '../../lib/sides'
import { rememberLength } from '../../lib/stylus'
import { dayAgo } from '../../lib/time'

const SHUFFLE = 'platter.shuffle'
const SHUFFLES: Record<Shuffle, string> = { any: 'Any record', rested: 'Not played lately' }

const reason =
  'inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-3 py-1 text-sm text-stone-700 dark:bg-stone-800 dark:text-stone-300'

const small = 'flex items-center gap-1 rounded-full px-3 py-1.5 text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100'

// A random pick from the dice button: a pick from the records showing (so it
// follows search and filters). steady: they've all been waiting, so there's no choice of how to pick
export function PlayPicker({
  items,
  scope,
  steady,
  onClose,
}: {
  items: LibraryItem[]
  scope?: string
  steady?: boolean
  onClose: () => void
}) {
  const { client } = useSignedIn()
  const { api } = useCloud()
  const listening = useListening()
  const folders = useCollectionMeta().data?.folders
  const { log, busy } = useLogPlay()
  const [chosen, setChosen] = useState(() => readChoice<Shuffle>(SHUFFLE, ['any', 'rested'], 'any'))
  const [opening, setOpening] = useState(false)
  const [offered] = useState(() => new Set<number>())
  const [pickId, setPickId] = useState<number | null>(null)
  const [found, setFound] = useState<{ id: number; release?: Release; failed?: boolean }>()

  // as they came, which have the album's own year and date
  const given = new Map(items.map((i) => [i.instanceId, i]))
  const rows = listening
    ? [...listening.rows, ...listening.theirs].flatMap((r) => {
        const item = given.get(r.item.instanceId)
        return item ? [{ ...r, item }] : []
      })
    : []
  const next = async (shuffle: Shuffle = steady ? 'any' : chosen) => {
    const r = pickToPlay(rows, offered, shuffle)
    if (!r) return
    offered.add(r.item.instanceId)
    const { releaseId: id } = r.item
    // read first, so the pick and its sides show together
    const release = await savedRelease(id).catch(() => undefined)
    setFound({ id, release })
    setPickId(r.item.instanceId)
  }
  const ready = Boolean(listening && rows.length)
  useEffect(() => {
    if (ready && pickId === null) void next()
  }, [ready]) // just the first pick, once plays have loaded
  const pick = rows.find((r) => r.item.instanceId === pickId)

  // for picking sides. One that isn't saved is asked for a moment after the roll, so rolling through a few
  // doesn't look every one of them up.
  const releaseId = pick?.item.releaseId
  const release = found?.id === releaseId ? found?.release : undefined
  useEffect(() => {
    if (!releaseId || release) return
    let gone = false
    const t = setTimeout(() => {
      getRelease(client, releaseId).then(
        (r) => {
          rememberLength(r)
          if (!gone) setFound({ id: releaseId, release: r })
        },
        () => !gone && setFound({ id: releaseId, failed: true }), // the whole record can still be played
      )
    }, 300)
    return () => {
      gone = true
      clearTimeout(t)
    }
  }, [client, releaseId])
  const tracklist = release && (release.tracklist ?? [])
  const split = pick && hasSides(pick.item.format, tracklist)

  function choose(shuffle: Shuffle) {
    if (shuffle === chosen) return
    writePref(SHUFFLE, shuffle)
    setChosen(shuffle)
    void next(shuffle)
  }

  async function putOn(sides?: PlayedSides) {
    if (!pick) return
    await log(pick.item, sides)
    onClose()
  }

  // guests get what's being picked from here, with nobody else's records
  async function haveGuests() {
    try {
      if (!parseGuests(guestsNow())) {
        setOpening(true)
        await openGuests(api!, items)
      }
      onClose()
      showGuests('open')
    } catch (e) {
      setOpening(false)
      toast(`Couldn’t open Next Spin. ${whyNot(e)}`, { tone: 'error' })
    }
  }

  const times = pick?.count ? `Played ${pick.count === 1 ? 'once' : `${pick.count} times`}` : ''
  const when = !pick
    ? ''
    : !pick.count && !pick.last
      ? 'Never played'
      : [times, pick.last && `last ${dayAgo(pick.last)}`].filter(Boolean).join(', ')
  const years = pick && turning(pick.item)
  const about = pick && [
    yearOf(pick.item) || undefined,
    pick.item.format.split(', ').slice(0, 2).join(', '),
    pick.item.owner ?? folders?.find((f) => f.id === pick.item.folderId && f.id !== 1)?.name,
  ]

  // opens with the first pick in it, or it'd grow on its way up
  if (pickId === null && !(listening && !rows.length)) return null

  return (
    <Sheet
      title="Up next"
      onClose={onClose}
      bodyClassName="p-5"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button haptic variant="secondary" onClick={() => next()} disabled={rows.length < 2 || busy}>
            <Dices size={18} aria-hidden />
            Roll again
          </Button>
          {/* not until there's a pick, so the button and its arrow come in as one */}
          <div className={`flex ${pick || (listening && !rows.length) ? '' : 'invisible'}`}>
            <Button haptic onClick={() => putOn()} disabled={!pick || busy} className={`min-w-0 flex-1 ${split ? 'rounded-r-none' : ''}`}>
              <Disc3 size={18} className={busy ? 'animate-spin' : ''} aria-hidden />
              Play it
            </Button>
            {pick && (
              <SidesMenu
                format={pick.item.format}
                tracklist={tracklist}
                failed={found?.id === releaseId && found?.failed}
                disabled={busy}
                onPick={putOn}
                className="h-full rounded-r-xl px-3"
                inSheet
              />
            )}
          </div>
        </div>
      }
    >
      {pick && (
        <div className="text-center">
          {/* the cover opens the record */}
          <Link
            href={recordHref(pick.item)}
            onClick={onClose}
            aria-label={`Open ${pick.item.title}`}
            className="relative mx-auto block w-full max-w-64"
          >
            <Cover item={pick.item} className="aspect-square w-full rounded-2xl shadow-xl ring-1 ring-black/10" />
            <span className="absolute right-2 bottom-2 rounded-full bg-black/50 p-1.5 text-white" aria-hidden>
              <ArrowUpRight size={16} />
            </span>
          </Link>
          <p className="mt-4 text-xl font-bold tracking-tight">{pick.item.title}</p>
          <p className="text-stone-600 dark:text-stone-300">{pick.item.artist}</p>
          <p className="mt-1 text-sm text-stone-500">{about?.filter(Boolean).join(' · ')}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {years && (
              <p className={reason}>
                <Cake size={14} aria-hidden />
                {years} years old this week
              </p>
            )}
            {when && (
              <p className={reason}>
                <Clock size={14} aria-hidden />
                {when}
              </p>
            )}
          </div>
          {scope && <p className="mt-3 text-xs text-stone-500">From {scope}</p>}
          {!steady && (
            <div className="mt-2 flex flex-wrap justify-center gap-x-1">
              <Menu
                short
                align="left"
                label="Pick from"
                current={SHUFFLES[chosen]}
                className="w-fit"
                buttonClassName={small}
                button={
                  <>
                    {SHUFFLES[chosen]}
                    <MenuArrow className="size-3.5" />
                  </>
                }
                items={(['any', 'rested'] as const).map((s) => ({
                  label: SHUFFLES[s],
                  checked: s === chosen,
                  onSelect: () => choose(s),
                }))}
              />
              {api && items.some((i) => !i.owner) && (
                <button type="button" onClick={haveGuests} disabled={opening} className={small}>
                  {opening ? <Disc3 size={14} className="animate-spin" aria-hidden /> : <Users size={14} aria-hidden />}
                  Next Spin
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}
