import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import page from '../../tests/fixtures/collection-page.json'
import wants from '../../tests/fixtures/wants.json'
import { eventually, json } from '../../tests/helpers'
import { saveSession } from '../auth/auth'
import { db, getSetting, type Session } from '../db/db'
import { setPlayFields } from '../lib/plays'
import { SessionProvider, useSession } from './session'
import { useSignOut } from './signOut'
import { SyncProvider, useSync } from './sync'

vi.mock('./prices', () => ({ checkPrices: async () => {}, stopPriceCheck: () => {} }))

// Discogs for two accounts, holding back whichever answer a test wants to
let hold: (url: string) => Promise<Response> | null = () => null
const discogs = async (input: RequestInfo | URL) => {
  const url = String(input)
  const held = hold(url)
  if (held) return held
  if (url.includes('/collection/value')) return json({ minimum: '$1.00', median: '$2.00', maximum: '$3.00' })
  if (url.includes('/wants')) return json(wants)
  if (url.includes('/collection/folders/0')) return json(collectionOf(url.includes('/users/second/') ? 2 : 1))
  return json({ username: 'x', curr_abbr: 'USD' })
}
const collectionOf = (...ids: number[]) => ({
  pagination: { ...page.pagination, items: ids.length },
  releases: ids.map((id) => ({ ...page.releases[0], instance_id: id })),
})

let root: Root
let here: { session: ReturnType<typeof useSession>; signOut: ReturnType<typeof useSignOut>; sync?: ReturnType<typeof useSync> }
function Synced() {
  here.sync = useSync()
  return null
}
function Probe() {
  here = { session: useSession(), signOut: useSignOut() }
  return here.session.session ? (
    <SyncProvider>
      <Synced />
    </SyncProvider>
  ) : null
}
async function logIn(username: string) {
  const s = await saveSession({ kind: 'token', token: username, username, userId: 1 } as Omit<Session, 'id'>)
  await act(async () => here.session.setSession(s))
}
const ids = async () => (await db.collection.toArray()).map((i) => i.instanceId)

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(discogs))
  setPlayFields({ count: 8, last: 9 })
  await db.delete()
  await db.open()
  root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      <SessionProvider initial={null}>
        <Probe />
      </SessionProvider>,
    ),
  )
})
afterEach(async () => {
  hold = () => null
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it.each([
  ['collection', '/collection/folders/0', () => json(collectionOf(1))],
  ['wantlist', '/wants', () => json(wants)],
  ['value', '/collection/value', () => json({ minimum: '$1.00', median: '$2.00', maximum: '$3.00' })],
])('saves nothing after signing out while the %s loads, and the next account gets its own', async (_, part, answer) => {
  let arrive = (_: Response) => {}
  let asked = false
  hold = (url) => {
    if (!url.includes('/users/first/') || !url.includes(part)) return null
    asked = true
    return new Promise((r) => (arrive = r))
  }
  await logIn('first')
  const running = here.sync!.sync()
  await eventually(() => expect(asked).toBe(true))
  await act(() => here.signOut())
  await act(async () => {
    arrive(answer())
    await running
  })
  await act(() => new Promise((r) => setTimeout(r, 50)))
  expect(await ids()).toEqual([])
  expect(await db.valueHistory.count()).toBe(0)
  expect(await getSetting('collectionSyncedAt')).toBeUndefined()
  expect(await getSetting('wantsSyncedAt')).toBeUndefined()

  await logIn('second')
  await act(() => here.sync!.sync())
  expect(await ids()).toEqual([2])
})

it('stays signed out when Discogs turns down a request from before', async () => {
  let arrive = (_: Response) => {}
  let asked = false
  hold = (url) => {
    if (url.includes('/oauth/identity')) {
      asked = true
      return new Promise((r) => (arrive = r))
    }
    return Promise.resolve(json({}, 401))
  }
  await logIn('first')
  const running = here.sync!.sync()
  await eventually(() => expect(asked).toBe(true))
  await act(() => here.signOut())
  await act(async () => {
    arrive(json({}, 401))
    await running
  })
  await act(() => new Promise((r) => setTimeout(r, 50)))
  expect(here.session.session).toBeNull()
  expect(await db.session.count()).toBe(0)
})

it('picks up records added and removed elsewhere on coming back, and otherwise only looks', async () => {
  let onDiscogs = [1, 2]
  let miscount = 0
  const asked = { looks: 0, loads: 0 }
  hold = (url) => {
    if (!url.includes('/collection/folders/0')) return null
    asked[url.includes('sort=added') ? 'looks' : 'loads']++
    const c = collectionOf(...onDiscogs)
    return Promise.resolve(json({ ...c, pagination: { ...c.pagination, items: c.pagination.items + miscount } }))
  }
  // synced an hour ago, so not out of date yet
  await db.settings.bulkPut(['collectionSyncedAt', 'wantsSyncedAt'].map((key) => ({ key, value: Date.now() - 60 * 60 * 1000 })))
  await logIn('first')
  await eventually(async () => expect(await ids()).toEqual([1, 2]))
  await eventually(async () => expect(await getSetting('collectionSeen')).toBeDefined())
  expect(asked).toEqual({ looks: 1, loads: 1 })

  let now = Date.now()
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const comeBack = async (looks: number) => {
    // a reload still on the wantlist would ignore it
    await eventually(() => expect(here.sync!.running).toBe(false))
    now += 2 * 60_000
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    await eventually(() => expect(asked.looks).toBe(looks))
  }
  try {
    // one swapped for another, so the count is the same
    onDiscogs = [1, 3]
    await comeBack(2)
    await eventually(async () => expect(await ids()).toEqual([1, 3]))
    onDiscogs = [1]
    await comeBack(3)
    await eventually(async () => expect(await ids()).toEqual([1]))
    await comeBack(4)
    expect(asked.loads).toBe(3)
    // a count that never matches the list is only loaded once
    miscount = 1
    await comeBack(5)
    await eventually(async () => expect(await getSetting('collectionSeen')).toBe('2:1'))
    await comeBack(6)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(asked.loads).toBe(4)
  } finally {
    clock.mockRestore()
  }
})
