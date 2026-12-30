import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DiscogsClient } from '../api/discogs/client'
import { getMaster, getRelease } from '../api/discogs/endpoints'
import { toast } from '../components/Toaster'
import { db, getSetting, setSetting, type LibraryItem } from '../db/db'
import { useKept } from '../db/kept'
import {
  latch,
  listening,
  logPlay,
  playFields,
  scheduleScrobbles,
  trimPlays,
  undoPlay,
  type Play,
  type PlayedSides,
  type PlayFields,
} from '../lib/plays'
import { sidesLabel } from '../lib/sides'
import { fillLengths, missesLengths, sideTimerOn, startSides, stopSideOf, timedSides } from '../lib/sideTimer'
import { sendUnsent } from '../lib/unsent'
import { useHousehold } from './household'
import { useSignedIn } from './session'
import { useFieldMatches, useFieldState } from './useFields'

// Which fields those were last time, for a play logged before they load, or with no connection
const PLAY_FIELDS = 'playFields'
export function useKeepPlayFields(ids: PlayFields | null) {
  useEffect(() => {
    if (ids) setSetting(PLAY_FIELDS, ids).catch(() => {})
  }, [ids])
}

// The Play Count and Last Played field ids, or null while they load
export function usePlayFields() {
  const matches = useFieldMatches()
  return useMemo(() => playFields(matches), [matches])
}

// Keeps the plays logged here from outnumbering the play count on Discogs (see trimPlays)
export function useTrimPlays() {
  const ids = usePlayFields()
  const items = useLiveQuery(() => db.collection.toArray(), [])
  useEffect(() => {
    if (!items || !ids) return
    getSetting<number>('collectionSyncedAt')
      .then((at) => trimPlays(items, ids, at ?? 0))
      .catch(() => {})
  }, [items, ids])
}

// Starts the side timer for a play just logged
async function timeSides(client: DiscogsClient, play: Play) {
  const release = await getRelease(client, play.releaseId).catch(() => undefined)
  let tracks = release?.tracklist ?? []
  // plenty of pressings have no lengths, where the album they're of does
  if (release?.master_id && missesLengths(tracks)) {
    const album = await getMaster(client, release.master_id).catch(() => undefined)
    tracks = fillLengths(tracks, album?.tracklist ?? [])
  }
  if (!(await db.plays.get(play.id!))) return // undone meanwhile
  startSides(play.uid!, timedSides(tracks, play.sides), play.at)
}

// how long the button stays busy, so a double tap is one play
const SETTLE = 600

// Logging a play from anywhere: counts it, shows a toast with Undo, and queues the scrobble if ListenBrainz
// is on. A play logged before the fields have loaded goes by the ones from last time, or waits for them.
export function useLogPlay() {
  const { client } = useSignedIn()
  const { matches, error } = useFieldState()
  const ids = useMemo(() => playFields(matches), [matches])
  const [fields] = useState(() => latch<PlayFields | Error>())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (ids) fields.set(ids)
    else if (error) fields.set(error)
    else fields.clear()
  }, [ids, error, fields])

  const log = useCallback(
    async (item: LibraryItem, sides?: PlayedSides): Promise<Play | null> => {
      setBusy(true)
      try {
        const known = ids ?? (await getSetting<PlayFields>(PLAY_FIELDS)) ?? (await fields.get())
        if (known instanceof Error) throw known
        const play = await logPlay(item, known, Date.now(), sides)
        void sendUnsent()
        scheduleScrobbles(client)
        if (sideTimerOn()) void timeSides(client, play)
        toast(sides ? `Logged ${sidesLabel(sides.sides)} of ${item.title}` : `Logged a play of ${item.title}`, {
          tone: 'success',
          action: {
            label: 'Undo',
            onClick: () =>
              undoPlay(play, known)
                .then(() => stopSideOf(play.uid))
                .then(sendUnsent)
                .catch((e) => toast(`Couldn’t undo: ${(e as Error).message}`, { tone: 'error' })),
          },
        })
        return play
      } catch (e) {
        toast(`Couldn’t log the play: ${(e as Error).message}`, { tone: 'error' })
        return null
      } finally {
        setTimeout(() => setBusy(false), SETTLE)
      }
    },
    [client, ids, fields],
  )
  return { log, busy }
}

// Plays of what's in your collection, and (theirs) of your housemates' records, by the plays logged here
export function useListening() {
  const ids = usePlayFields()
  const { items: theirItems } = useHousehold()
  const mine = useKept(
    `listening ${ids?.count} ${ids?.last}`,
    async () => {
      const [items, plays] = await Promise.all([db.collection.toArray(), db.plays.toArray()])
      return { rows: listening(items, plays, ids ?? {}), plays }
    },
    [ids?.count, ids?.last],
  )
  return useMemo(() => mine && { ...mine, theirs: listening(theirItems, mine.plays, {}) }, [mine, theirItems])
}
