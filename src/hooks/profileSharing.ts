import { useCallback, useEffect, useRef, useState } from 'react'
import type { Sections, Who } from '../../worker/profile'
import { db } from '../db/db'
import type { About, CloudApi } from '../lib/cloudApi'
import { awaitPlayFields } from '../lib/plays'
import { forgetSent, lastPlayed, publishAbout, publishProfile, type CopyChoice, type ProfileAbout } from '../lib/profile'
import { useSession } from './session'
import { DISCOGS_WAIT, SOON, useDiscogsExtras, usePasses } from './sharing'

const EMPTY_ABOUT: About = { bio: '', setup: {}, links: {}, location: '', pronouns: '', pinned: null, playing: false }

// What the profile is built from, and what of it fills in by itself
const SHOWN = new Set(['collection', 'wants', 'plays'])
const BACKGROUND = new Set(['masters', 'lengths'])

// The profile's settings, and publishing what it shows: a few seconds after anything it's built from
// changes on this device (or comes in from another one), and straight away when a setting changes.
export function useProfileSharing(api: CloudApi | null) {
  const { session, client } = useSession()
  const [sections, setSectionsState] = useState<Sections | null>(null)
  const [details, setDetailsState] = useState<string[]>([])
  const [about, setAboutState] = useState<About>(EMPTY_ABOUT)
  const [who, setWhoState] = useState<Who>('private')
  const [gifts, setGiftsState] = useState(false)
  const [hidden, setHidden] = useState(false)
  // the same as the state, for share() to read without waiting on a render
  const shared = useRef<Sections>({})
  const open = useRef(false) // there's a profile: it isn't Private
  const chosen = useRef<string[]>([])
  const playing = useRef(false) // the record last played goes up with the picture

  const username = client && session && session.kind !== 'demo' ? session.username : null
  const { picture, copyChoice } = useDiscogsExtras(client, username)

  const showing = () => open.current || Object.values(shared.current).some((v) => v === 'public')
  // false when part of it has to wait for the next try
  const publish = useCallback(async () => {
    if (!api || !showing()) return true
    // how many records they have is part of their collection, so it only goes with that section
    const about: ProfileAbout = shared.current.collection === 'public' ? { records: await db.collection.count() } : {}
    if (playing.current) {
      const last = await lastPlayed()
      if (last) about.playing = last
    }
    // without it the profile keeps the one from last time
    const avatar = await picture?.()
    if (avatar) about.avatar = avatar
    // the names of the fields whose values go up with each record, when some do. Without them the
    // records wait for the next try, rather than going without the details they had.
    let choice: CopyChoice | undefined
    if (shared.current.collection === 'public') {
      const found = await copyChoice(chosen.current)
      if (found === null) {
        await publishAbout(api, shared.current, about, Date.now(), open.current)
        return false
      }
      choice = found
    }
    // Stats waits for the play count fields (Shell hands them over once they load), so without them
    // it goes on the next try
    const stats = shared.current.stats !== 'public' || Boolean(await awaitPlayFields(DISCOGS_WAIT))
    await publishProfile(api, shared.current, about, Date.now(), choice, open.current)
    return stats
  }, [api, picture, copyChoice])

  const { now: share, within } = usePasses(api, publish, SHOWN, BACKGROUND)

  useEffect(() => {
    if (!api) {
      setSectionsState(null)
      shared.current = {}
      return
    }
    // tried again until it loads (it may start offline), since the profile screens wait on it
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const load = () => {
      clearTimeout(timer)
      api
        .profileSettings()
        .then(({ sections: saved, who: found, hidden: down, details: picked = [], gifts: reserving = false, ...rest }) => {
          if (stopped) return
          const loaded = { ...EMPTY_ABOUT, ...rest }
          playing.current = loaded.playing
          setAboutState(loaded)
          shared.current = saved
          open.current = found !== 'private'
          chosen.current = picked
          setDetailsState(picked)
          setSectionsState(saved)
          setWhoState(found)
          setHidden(down)
          setGiftsState(reserving)
          window.removeEventListener('online', load)
          // what's changed since it was last open
          within(SOON)
        })
        .catch(() => {
          if (!stopped) timer = setTimeout(load, 30_000)
        })
    }
    load()
    window.addEventListener('online', load)
    return () => {
      stopped = true
      clearTimeout(timer)
      window.removeEventListener('online', load)
    }
  }, [api, within])

  return {
    sections,
    setSections: async (next: Sections) => {
      if (!api) return
      const { sections: saved } = await api.setSections(next)
      shared.current = saved
      setSectionsState(saved)
      await forgetSent(saved)
      await share()
    },
    who,
    hidden,
    setWho: async (next: Who) => {
      if (!api) return
      const { who: saved } = await api.setWho(next)
      setWhoState(saved)
      // opening it sends the picture that goes with it
      const opening = !open.current && saved !== 'private'
      open.current = saved !== 'private'
      if (opening) await share()
    },
    details,
    setDetails: async (next: string[]) => {
      if (!api) return
      const { details: saved } = await api.setDetails(next)
      chosen.current = saved
      setDetailsState(saved)
      await share()
    },
    gifts,
    setGifts: async (on: boolean) => {
      if (api) setGiftsState((await api.setGifts(on)).gifts)
    },
    about,
    setAbout: async (next: About): Promise<{ published: Promise<void> }> => {
      if (!api) return { published: Promise.resolve() }
      const saved = await api.setAbout(next)
      setAboutState(saved)
      // showing or hiding the record last played goes up straight away, without holding up the save
      if (saved.playing === playing.current) return { published: Promise.resolve() }
      playing.current = saved.playing
      return { published: share().catch(() => {}) }
    },
  }
}
