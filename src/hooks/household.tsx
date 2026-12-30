import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { toast } from '../components/Toaster'
import { db, getSetting, setSetting, type LibraryItem } from '../db/db'
import { useKept } from '../db/kept'
import type { CloudApi, HouseholdState, Housemate, Sharing } from '../lib/cloudApi'
import { andList } from '../lib/format'
import {
  clearHousehold,
  hasCompany,
  HOUSEHOLD,
  householdIndex,
  housemateItem,
  inHousehold,
  NOBODY,
  publishHousehold,
  publishStylus,
  pullHousehold,
  pullStylus,
  type InHousehold,
} from '../lib/household'
import { useCloud } from './cloud'
import { useOnReturn } from './onReturn'
import { useSession } from './session'
import { SOON, useDiscogsExtras, usePasses } from './sharing'
import { useCollectionMeta } from './useCollectionMeta'
import { useFieldMatches } from './useFields'

const INVITED = 'householdInvited' // invitations already mentioned
const PATH = '/account/household'
const SHOWN = new Set(['collection', 'plays'])
const BACKGROUND = new Set(['masters', 'lengths'])
const EVERY = 60_000 // while the app is on screen
const ALONE = 5 * 60_000 // without a household, when all there is to hear about is an invitation
const WATCHING = 5000 // on the household page, or with an invitation just sent, when someone may be about to join
const JUST_SENT = 10 * 60_000
const ARRIVING = 3000 // just after someone joins, while their records are on the way
const ARRIVES_WITHIN = 2 * 60_000

type HouseholdCtx = {
  state: HouseholdState | null // null until it's known
  others: Housemate[] // the people you share with. Empty without a household.
  items: LibraryItem[] // their records, each with its owner
  owners: (releaseId: number, masterId?: number) => InHousehold
  refresh: () => Promise<void>
  // does something to the household, then shows how it turned out
  change: (action: (api: CloudApi) => Promise<unknown>) => Promise<void>
  setSharing: (sharing: Sharing) => Promise<void>
}

const NONE: LibraryItem[] = []
const NO_ONE: Housemate[] = []

// nobody, for pages shown signed out
const HouseholdContext = createContext<HouseholdCtx>({
  state: null,
  others: NO_ONE,
  items: NONE,
  owners: () => ({ same: [], pressing: [] }),
  refresh: async () => {},
  change: async () => {},
  setSharing: async () => {},
})

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { session, client } = useSession()
  const { api, available, enabled } = useCloud()
  const [path, navigate] = useLocation()
  const demo = session?.kind === 'demo'
  const saved = useKept('household', async () => (await getSetting<HouseholdState>(HOUSEHOLD)) ?? null, [])
  const state = enabled ? (saved ?? null) : null
  const others = useMemo(() => {
    const list = state?.members.filter((m) => !m.you) ?? []
    return list.length ? list : NO_ONE
  }, [state])

  // read by whatever's under way, which must stop saving once this account is out
  const current = useRef(api)
  current.current = api
  const at = useRef(path)
  at.current = path

  const { picture, copyChoice } = useDiscogsExtras(client, demo ? null : (session?.username ?? null))
  const again = useRef(async () => {}) // refresh, below
  const send = useCallback(
    async (now: boolean) => {
      if (!api || !hasCompany(await getSetting<HouseholdState>(HOUSEHOLD))) return true
      // asked for again, since another device may have changed what's shared
      const latest = await api.household()
      const still = () => current.current === api
      await publishStylus(api, latest, still)
      const choice = await copyChoice(latest.sharing.details)
      if (choice === null) return false
      const sent = await publishHousehold(api, latest, { choice, picture: await picture?.(), now, still })
      // the first time counts even with nothing to send, since it's what says they're in
      if (sent || !latest.members.find((m) => m.you)?.publishedAt) again.current().catch(() => {})
      return true
    },
    [api, copyChoice, picture],
  )
  const urgent = useRef(false) // what's shared was changed here
  const pass = useCallback(async () => {
    const done = await send(urgent.current)
    if (done) urgent.current = false
    return done
  }, [send])
  const { now: share, within } = usePasses(api, pass, SHOWN, BACKGROUND)

  // One at a time, and one asked for while another runs starts after it, so it sees the latest
  const running = useRef<Promise<void>>(Promise.resolve())
  const checkedAt = useRef(0)
  const refresh = useCallback(() => {
    const next = running.current.then(async () => {
      if (!api) return
      const still = () => current.current === api
      checkedAt.current = Date.now()
      const latest = await api.household()
      if (!still()) return
      const before = (await getSetting<HouseholdState>(HOUSEHOLD)) ?? NOBODY
      await setSetting(HOUSEHOLD, latest)
      await pullHousehold(api, latest, still)
      await pullStylus(api, latest, still)
      const joined = (s: HouseholdState) => s.members.find((m) => m.you)?.joinedAt
      if (hasCompany(latest) && (!hasCompany(before) || joined(before) !== joined(latest))) within(0)
      // not to whoever just joined, who has everyone else to meet
      const known = new Set(before.members.map((m) => m.username))
      const came = latest.members.filter((m) => !m.you && !known.has(m.username)).map((m) => m.username)
      if (came.length && joined(before) !== undefined && joined(before) === joined(latest)) {
        toast(`${andList(came)} joined your household`, {
          action: { label: 'View', onClick: () => navigate(came.length > 1 ? PATH : `/?whose=${encodeURIComponent(came[0])}`) },
        })
      }
    })
    running.current = next.catch(() => void (checkedAt.current = 0))
    return next
  }, [api, within, navigate])

  again.current = refresh

  const onReturn = useCallback(() => {
    if (Date.now() - checkedAt.current >= WATCHING) refresh().catch(() => {})
  }, [refresh])
  const nothing = useCallback(() => {}, [])
  useOnReturn(api ? onReturn : undefined, nothing)
  // what's changed here since it was last open
  useEffect(() => {
    if (api) within(SOON)
  }, [api, within])

  const watching = path === PATH || Boolean(state?.sent.some((s) => Date.now() - s.since < JUST_SENT))
  const together = hasCompany(state ?? undefined)
  // straight away on opening the page, not at the next check
  useEffect(() => {
    if (path === PATH) onReturn()
  }, [path, onReturn])
  // worked out again with every answer, so it stops once they're in or it's been long enough
  const arriving = others.length > 0 && state!.members.some((m) => !m.publishedAt && Date.now() - m.joinedAt < ARRIVES_WITHIN)
  useEffect(() => {
    if (!api) return
    const timer = setInterval(
      () => document.visibilityState === 'visible' && refresh().catch(() => {}),
      arriving ? ARRIVING : watching ? WATCHING : together ? EVERY : ALONE,
    )
    return () => clearInterval(timer)
  }, [api, arriving, watching, together, refresh])

  // signed out of the Platter account here: theirs aren't yours to keep
  useEffect(() => {
    if (available && !enabled) clearHousehold().catch(() => {})
  }, [available, enabled])

  // a new invitation is mentioned once. The demo's is on its account page.
  const invites = state?.invites
  useEffect(() => {
    if (!invites?.length || demo) return
    ;(async () => {
      const seen = (await getSetting<string[]>(INVITED)) ?? []
      const ids = invites.map((i) => `${i.id}:${i.since}`)
      const fresh = invites.filter((_, n) => !seen.includes(ids[n]))
      if (!fresh.length) return
      await setSetting(INVITED, ids)
      if (at.current !== PATH) {
        toast(`${fresh[0].username} invited you to their household`, { action: { label: 'View', onClick: () => navigate(PATH) } })
      }
    })().catch(() => {})
  }, [invites, demo, navigate])

  const found = useLiveQuery(() => db.housemates.toArray(), [])
  const meta = useCollectionMeta()
  const matches = useFieldMatches()
  const items = useMemo(() => {
    const names = new Set(others.map((m) => m.username))
    const theirs = (found ?? []).filter((h) => names.has(h.owner))
    return theirs.length ? theirs.map((h) => housemateItem(h, meta.data?.fields ?? [], matches ?? [])) : NONE
  }, [found, others, meta.data, matches])
  const index = useMemo(() => householdIndex(items as Required<Pick<LibraryItem, 'owner' | 'releaseId' | 'masterId'>>[]), [items])
  const owners = useCallback((releaseId: number, masterId?: number) => inHousehold(index, releaseId, masterId), [index])

  const change = useCallback(
    async (action: (api: CloudApi) => Promise<unknown>) => {
      if (!api) return
      try {
        await action(api)
      } finally {
        // even when it was turned down, which usually means what's on screen is out of date
        await refresh().catch(() => {})
      }
    },
    [api, refresh],
  )

  const setSharing = useCallback(
    async (sharing: Sharing) => {
      if (!api) return
      const kept = await api.setSharing(sharing)
      const now = (await getSetting<HouseholdState>(HOUSEHOLD)) ?? NOBODY
      await setSetting(HOUSEHOLD, { ...now, sharing: kept })
      urgent.current = true
      await share()
    },
    [api, share],
  )

  const value = useMemo(
    () => ({ state, others, items, owners, refresh, change, setSharing }),
    [state, others, items, owners, refresh, change, setSharing],
  )
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>
}

export const useHousehold = () => useContext(HouseholdContext)
