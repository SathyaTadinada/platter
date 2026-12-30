import { useState } from 'react'
import { toast } from '../../components/Toaster'
import { useCloud } from '../../hooks/cloud'
import { statusOf, whyNot, type Gifts } from '../../lib/cloudApi'
import type { ProfileItem } from '../../lib/profile'
import { readPref, writePref } from '../../lib/prefs'
import type { Published } from './usePublished'

// The titles of what this browser reserved, by profile, to name one that's left the wantlist since
const KEY = 'platter.gifts'
type Titles = Record<string, Record<number, string>>
function readTitles(): Titles {
  try {
    return (JSON.parse(readPref(KEY) ?? '{}') ?? {}) as Titles
  } catch {
    return {}
  }
}
function saveTitles(username: string, titles: Record<number, string>) {
  const { [username]: _, ...others } = readTitles()
  writePref(KEY, JSON.stringify(Object.keys(titles).length ? { ...others, [username]: titles } : others))
}

const MOST = 20 // as worker/gifts has it

// Reserving records on someone's wantlist. What's taken is only asked for, and only shows, once a visitor
// starts: a wantlist's owner can open their own profile signed out, or on someone else's phone.
export function useGifts(username: string, { gifts, setGifts, load }: Pick<Published, 'gifts' | 'setGifts' | 'load'>) {
  const { reader } = useCloud()
  const [busy, setBusy] = useState<number | true | null>(null) // the release being changed, or true for all of it

  const show = (next: Gifts) => {
    const titles = readTitles()[username] ?? {}
    saveTitles(username, Object.fromEntries(next.mine.flatMap((m) => (titles[m.release] ? [[m.release, titles[m.release]]] : []))))
    setGifts(next)
  }

  async function change(what: number | true, ask: () => Promise<Gifts>, why: (status?: number) => string | undefined) {
    setBusy(what)
    try {
      show(await ask())
      return true
    } catch (e) {
      toast(why(statusOf(e)) ?? whyNot(e), { tone: 'error' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // what's there now, after a refusal means what's on screen is out of date
  const refresh = () => reader.gifts(username).then(show, () => setGifts(null))

  const closed = (status?: number) => (status === 404 ? 'Nothing can be reserved here right now.' : undefined)
  const start = () => change(true, () => reader.gifts(username), closed)

  async function takeBack(release: number) {
    await change(release, () => reader.takeBackGift(username, release), closed)
  }

  async function reserve(key: string, item: ProfileItem) {
    let refused: number | undefined
    saveTitles(username, { ...readTitles()[username], [item.id]: item.title })
    const done = await change(
      item.id,
      () => reader.reserveGift(username, key),
      (status) => {
        refused = status
        if (status === 409) return 'Someone else is getting that one.'
        if (status === 404) return `That isn’t on ${username}’s wantlist anymore.`
        if (status === 422) return `You can reserve up to ${MOST} records.`
      },
    )
    if (done) {
      toast(`${username} won’t know unless they look.`, {
        tone: 'success',
        action: { label: 'Undo', onClick: () => void takeBack(item.id) },
      })
    } else if (refused === 409 || refused === 404) {
      if (refused === 404) void load()
      await refresh()
    }
  }

  const titles = gifts ? (readTitles()[username] ?? {}) : {}
  return {
    gifts,
    busy,
    start,
    stop: () => setGifts(null),
    reserve,
    takeBack,
    gone: (gifts?.gone ?? []).map((release) => ({ release, title: titles[release] ?? 'A record you reserved' })),
  }
}
