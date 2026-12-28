import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, type LibraryItem } from '../../db/db'
import { useLogPlay } from '../../hooks/plays'
import { housemateCopies } from '../../lib/household'
import { currentKey } from '../../lib/nav'
import type { Play } from '../../lib/plays'

// What each visit to this page logged, kept for the tab, so going back to it or reloading doesn't
// log the play again. Ones still on their way are only known until a reload.
const KEY = 'platter.played'
type Played = { instanceId: number; playId: number }
const logging = new Map<string, Promise<Play | null>>()

function playedHere(): Record<string, Played> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}

// The record this visit is playing, and how logging it went
export function usePlayOnce() {
  const { log } = useLogPlay()
  const [saved] = useState(() => playedHere()[currentKey()])
  const [chosen, setChosen] = useState<number | null>(saved?.instanceId ?? null)
  const [playId, setPlayId] = useState<number | null>(saved?.playId ?? null)
  const [failed, setFailed] = useState(false)

  async function play(i: LibraryItem) {
    setChosen(i.instanceId)
    setPlayId(null)
    setFailed(false)
    const page = currentKey()
    const going = logging.get(page) ?? log(i)
    logging.set(page, going)
    const p = await going.finally(() => logging.delete(page))
    if (p?.id === undefined) return setFailed(true)
    sessionStorage.setItem(KEY, JSON.stringify({ ...playedHere(), [page]: { instanceId: i.instanceId, playId: p.id } }))
    setPlayId(p.id)
  }

  const item = useLiveQuery(
    async () => (chosen ? ((await db.collection.get(chosen)) ?? (await housemateCopies('instanceId', [chosen]))[0]) : undefined),
    [chosen],
  )
  // undone from the toast: the play is gone
  const undone = useLiveQuery(async () => (playId ? !(await db.plays.get(playId)) : false), [playId])
  const state: 'undone' | 'failed' | 'logging' | 'logged' = undone ? 'undone' : failed ? 'failed' : playId === null ? 'logging' : 'logged'

  return { item, picked: chosen !== null, already: Boolean(saved), state, play }
}
