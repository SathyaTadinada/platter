import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeAuth, fakeClock, json } from '../../tests/helpers'
import { DiscogsClient, RateLimiter } from '../api/discogs/client'
import { db, type LibraryItem, type Unsent, type WantItem } from '../db/db'
import { logPlay, setPlayFields, undoPlay } from './plays'
import { syncCollection, syncWants } from './sync'
import { copySaved, editCopy, editWant, sendUnsent, setSender } from './unsent'

// A small Discogs with one copy (9, of release 7) and a wantlist
let copy: { folder: number; rating: number; notes: Record<number, string> } | null
let wants: Set<number>
let sent: string[]
// what to do instead of answering: nothing, a refusal, or something of the test's own
let instead: (what: string) => Response | Promise<Response> | null

const copies = () =>
  copy
    ? [
        {
          id: 7,
          instance_id: 9,
          folder_id: copy.folder,
          rating: copy.rating,
          date_added: '2026-01-01T00:00:00-08:00',
          basic_information: { id: 7, title: 'T', year: 0, artists: [], labels: [], formats: [], genres: [], styles: [] },
          notes: Object.entries(copy.notes).map(([id, value]) => ({ field_id: Number(id), value })),
        },
      ]
    : []
const pagination = (items: number) => ({ page: 1, pages: 1, per_page: 100, items, urls: {} })
const discogs = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const path = new URL(String(input)).pathname
  const method = init?.method ?? 'GET'
  const body = init?.body ? JSON.parse(String(init.body)) : {}
  const what = `${method} ${path.replace('/users/me/', '')}${init?.body ? ` ${Object.values(body)[0]}` : ''}`
  if (method !== 'GET') sent.push(what)
  // read before any wait, like a page that was already on its way
  const [list, wanted] = [copies(), [...wants]]
  const other = await instead(what)
  if (other) return other
  if (path.endsWith('/wants')) return json({ pagination: pagination(wanted.length), wants: wanted.map((id) => ({ ...copies()[0], id })) })
  const want = /wants\/(\d+)$/.exec(path)
  if (want) {
    if (method === 'PUT') wants.add(Number(want[1]))
    else if (!wants.delete(Number(want[1]))) return json({ message: 'Not on it' }, 404)
    return json({ id: 7 })
  }
  if (method === 'GET') return json({ pagination: pagination(list.length), releases: list })
  const at = /folders\/(\d+)\/releases\/7\/instances\/9(?:\/fields\/(\d+))?$/.exec(path)
  if (!at || !copy || Number(at[1]) !== copy.folder) return json({ message: 'Not found' }, 404)
  if (at[2]) copy.notes[Number(at[2])] = body.value
  else if (body.rating !== undefined) copy.rating = body.rating
  else copy.folder = body.folder_id
  return json(null, 204)
}) as typeof fetch

const k = fakeClock(Date.now())
const makeClient = () => new DiscogsClient(fakeAuth, discogs, new RateLimiter(1000, 60_000, k.now, k.sleep), k.sleep, k.now)
const refused = vi.fn((_c: Unsent, _title: string | undefined, _message: string) => {})
let signedIn: boolean
const here = async () => (await db.collection.get(9))!
const ids = { count: 8, last: 9 }
const want = { releaseId: 7, title: 'T' } as WantItem
const at = 'collection/folders/1/releases/7/instances/9'
const noAnswer = async () => {
  throw new TypeError('Failed to fetch')
}
const no = () => json({ message: 'No luck' }, 422)

beforeEach(async () => {
  copy = { folder: 1, rating: 3, notes: { 3: 'Note', 8: '5' } }
  wants = new Set()
  sent = []
  instead = () => null
  signedIn = true
  refused.mockClear()
  await Promise.all([db.collection.clear(), db.wants.clear(), db.plays.clear(), db.unsent.clear(), db.settings.clear()])
  await db.collection.put({
    instanceId: 9,
    releaseId: 7,
    folderId: 1,
    title: 'T',
    rating: 3,
    fields: { 3: 'Note', 8: '5' },
  } as unknown as LibraryItem)
  setPlayFields(ids)
  setSender({ client: makeClient(), username: 'me', still: () => signedIn, refused, done: () => {} })
})
afterEach(() => {
  setSender(null)
  vi.unstubAllGlobals()
})

it('sends only the last of several quick taps, and nothing when they end where they started', async () => {
  await editWant(want, true)
  await editWant(want, false)
  for (const rating of [1, 2, 5]) await editCopy(9, { rating })
  expect(await sendUnsent()).toBe(true)
  expect(sent).toEqual([`POST ${at} 5`])
  expect(await db.unsent.count()).toBe(0)
})

it('sends a change made while the one before it is on its way', async () => {
  let answer = () => {}
  instead = (what) => (what.startsWith('PUT') ? new Promise((r) => (answer = () => r(json({ id: 7 })))) : null)
  await editWant(want, true)
  const first = sendUnsent()
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  // back to how it was, but Discogs may have the other by now
  await editWant(want, false)
  answer()
  await Promise.all([first, sendUnsent()])
  expect(sent).toEqual(['PUT wants/7', 'DELETE wants/7'])
  expect(await db.unsent.count()).toBe(0)
})

it('keeps changes until Discogs answers, through a reload', async () => {
  instead = noAnswer
  await editWant(want, true)
  await editCopy(9, { rating: 5, folderId: 2, fields: { 3: 'New' } })
  const play = await logPlay(await here(), ids)
  expect(await sendUnsent()).toBe(false)
  expect(refused).not.toHaveBeenCalled()

  // Discogs answers again, and the collection reloads before the changes went out
  instead = () => null
  await db.settings.put({ key: 'collectionSyncedAt', value: Date.now() - 60_000 })
  await syncCollection(makeClient(), 'me')
  await syncWants(makeClient(), 'me')
  expect(await here()).toMatchObject({ rating: 5, folderId: 2, fields: { 3: 'New', 8: '6' } })
  expect(await db.wants.count()).toBe(1)
  expect(await db.plays.count()).toBe(1)

  expect(await sendUnsent()).toBe(true)
  expect(copy).toMatchObject({ folder: 2, rating: 5, notes: { 3: 'New', 8: '6', 9: (await here()).fields[9] } })
  expect([...wants]).toEqual([7])
  expect(await db.plays.get(play.id!)).toBeDefined()
})

it('keeps a change that was sent while a reload was bringing back the old value', async () => {
  let page: (() => void) | undefined
  let old: ReturnType<typeof copies> = []
  await editCopy(9, { rating: 5 })
  instead = (what) => {
    if (!what.startsWith('GET collection/folders/0/')) return null
    old = copies()
    return new Promise((r) => (page = () => r(json({ pagination: pagination(1), releases: old }))))
  }
  const reload = syncCollection(makeClient(), 'me')
  await vi.waitFor(() => expect(page).toBeDefined())
  await sendUnsent()
  expect(copy!.rating).toBe(5)
  expect(old[0].rating).toBe(3)
  page!()
  await reload
  expect((await here()).rating).toBe(5)
})

it('puts back only what Discogs turns down, with the play it came from', async () => {
  instead = (what) => (what.includes('/fields/8') ? no() : null)
  await editCopy(9, { rating: 5 })
  await logPlay(await here(), ids)
  expect(await sendUnsent()).toBe(true)
  expect(await here()).toMatchObject({ rating: 5, fields: { 3: 'Note', 8: '5', 9: '' } })
  expect(copy!.notes).toEqual({ 3: 'Note', 8: '5' })
  expect(await db.plays.count()).toBe(0)
  expect(refused.mock.calls.map(([, title, message]) => [title, message])).toEqual([['T', 'No luck']])

  instead = (what) => (what.startsWith('DELETE') ? no() : null)
  wants.add(7)
  await db.wants.put(want)
  await editWant(want, false)
  await sendUnsent()
  expect(await db.wants.get(7)).toEqual(want)
})

it('undoes a play before and after Discogs has it', async () => {
  await undoPlay(await logPlay(await here(), ids), ids)
  await sendUnsent()
  expect(sent).toEqual([])

  const play = await logPlay(await here(), ids)
  await sendUnsent()
  expect(copy!.notes[8]).toBe('6')
  await undoPlay(play, ids)
  await sendUnsent()
  expect(copy!.notes).toMatchObject({ 8: '5', 9: '' })
  expect(await db.plays.count()).toBe(0)
})

it('adds a play that waited to the ones logged on another device since', async () => {
  await logPlay(await here(), ids)
  await db.unsent.toCollection().modify((u) => void (u.at -= 120_000))
  copy!.notes[8] = '7'
  await sendUnsent()
  expect(copy!.notes[8]).toBe('8')
  expect((await here()).fields[8]).toBe('8')
})

it('finds a record that was moved or removed somewhere else', async () => {
  copy!.folder = 4
  expect(await editCopy(9, { rating: 5 }).then(() => copySaved(9, { rating: 5 }))).toBe(true)
  expect(copy!.rating).toBe(5)
  expect((await here()).folderId).toBe(4)

  copy = null
  await editCopy(9, { rating: 1 })
  expect(await copySaved(9, { rating: 1 })).toBe(false)
  expect(refused.mock.calls[0][2]).toBe('It isn’t in your collection anymore.')
})

it('saves nothing after signing out', async () => {
  instead = () => {
    signedIn = false
    return no()
  }
  await editCopy(9, { rating: 5 })
  expect(await sendUnsent()).toBe(false)
  expect((await here()).rating).toBe(5)
  expect(refused).not.toHaveBeenCalled()
})

it('puts a rating back when Discogs says it saved it but didn’t', async () => {
  instead = (what) => (what.startsWith('POST') ? json(null, 204) : null)
  await editCopy(9, { rating: 5 })
  expect(await copySaved(9, { rating: 5 })).toBe(false)
  expect((await here()).rating).toBe(3)
  expect(refused.mock.calls.at(-1)?.[2]).toBe('Discogs isn’t saving ratings from your account.')
  expect(await db.unsent.count()).toBe(0)
})
