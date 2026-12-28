import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { db, getSetting, setSetting, type LibraryItem, type QueueItem } from '../db/db'
import { QueueProvider, useQueue } from './queue'

const api = vi.hoisted(() => ({ add: vi.fn(), lookup: vi.fn(), refresh: vi.fn() }))
vi.mock('../api/discogs/endpoints', async (original) => ({
  ...(await original<object>()),
  addToFolder: api.add,
  getFields: async () => ({ fields: [] }),
  getProfile: async () => ({}),
}))
vi.mock('../lib/lookup', () => ({ lookupBarcode: (_: unknown, barcode: string) => api.lookup(barcode) }))
vi.mock('../lib/sync', () => ({ refreshReleases: api.refresh }))

const session = { client: {}, session: { username: 'me' } }
const sync = { sync: vi.fn() }
vi.mock('./session', () => ({ useSession: () => session, useStillSignedIn: () => () => true }))
vi.mock('./sync', () => ({ useSync: () => sync }))
// a new function on every render, as the real one is
vi.mock('./cloud', () => ({ useCloud: () => ({ claim: async () => true }) }))

it('leaves a record being added alone when the page around it re-renders', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const settle = () => act(() => new Promise((r) => setTimeout(r, 50)))
  // opening puts back what an earlier visit left half added, so once that's done it has settled
  const left = await db.queue.add({ status: 'adding', createdAt: 0, source: 'scan' } as QueueItem)
  await act(async () => root.render(<QueueProvider>one</QueueProvider>))
  await eventually(async () => expect((await db.queue.get(left))?.status).toBe('ready'))
  const id = await db.queue.add({ status: 'adding', createdAt: 1, source: 'scan' } as QueueItem)
  await act(async () => root.render(<QueueProvider>two</QueueProvider>))
  await settle()
  expect((await db.queue.get(id))?.status).toBe('adding')
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('leaves a record another tab is adding alone until that tab is done', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // a lock another tab has, handed over when it lets go
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  const request = vi.fn(async (_: string, job: () => Promise<unknown>) => held.then(job))
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
  const id = await db.queue.add({ status: 'adding', createdAt: 1, source: 'scan' } as QueueItem)
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(<QueueProvider>one</QueueProvider>))
  await eventually(() => expect(request).toHaveBeenCalled())
  expect((await db.queue.get(id))?.status).toBe('adding')
  release()
  await eventually(async () => expect((await db.queue.get(id))?.status).toBe('ready'))
  await act(async () => root.unmount())
  Reflect.deleteProperty(navigator, 'locks')
  vi.unstubAllGlobals()
})

const release = (id: number) => ({ id, title: `T${id}`, artist: 'A' })
const statusOf = async (id?: number) => (await db.queue.get(id!))?.status
async function open() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let queue!: ReturnType<typeof useQueue>
  const Probe = () => ((queue = useQueue()), null)
  const root = createRoot(document.createElement('div'))
  const render = () =>
    root.render(
      <QueueProvider>
        <Probe />
      </QueueProvider>,
    )
  await act(async () => render())
  return { root, queue: () => queue }
}
// an answer that comes when the test says so
function held<T>() {
  let give!: (v: T) => void
  const answer = new Promise<T>((r) => (give = r))
  return { answer, give }
}

it('adds during a lookup, and looks up what was scanned during an add', async () => {
  await db.queue.clear()
  const first = held<object>()
  const adding = held<object>()
  const none = { kind: 'none', mb: [] }
  api.lookup.mockReset().mockReturnValueOnce(first.answer).mockResolvedValue(none)
  api.add.mockReset().mockReturnValue(adding.answer)
  api.refresh.mockResolvedValue(true)
  const ready = await db.queue.add({ status: 'ready', createdAt: 0, source: 'csv', release: release(1) } as QueueItem)
  const [one, two] = [1, 2].map((n) => ({ status: 'pending', createdAt: n, source: 'scan', barcode: `${n}` }) as QueueItem)
  const [a, b] = [await db.queue.add(one), await db.queue.add(two)]
  const { root, queue } = await open()
  await eventually(() => expect(api.lookup).toHaveBeenCalledTimes(1))

  // Add waits for the lookup under way
  let run!: Promise<void>
  await act(async () => void (run = queue().startAdding({ folderId: 1, removeFromWantlist: false })))
  await act(async () => first.give(none))
  await eventually(() => expect(api.add).toHaveBeenCalledTimes(1))
  expect(await statusOf(a)).toBe('notfound')

  const scanned = await db.queue.add({ status: 'pending', createdAt: 3, source: 'scan', barcode: '3' } as QueueItem)
  await act(async () => queue().kick())
  await act(async () => {
    adding.give({ instance_id: 5 })
    await run
  })
  await eventually(async () => expect([await statusOf(b), await statusOf(scanned)]).toEqual(['notfound', 'notfound']))
  expect(await statusOf(ready)).toBe('added')
  expect(await getSetting('batchAddJob')).toBeNull()
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('fetches what a run cut short had already added, once it carries on', async () => {
  await db.queue.clear()
  api.refresh.mockReset().mockResolvedValue(true)
  api.add.mockReset().mockResolvedValue({ instance_id: 12 })
  const row = (o: object) => ({ createdAt: 1, source: 'csv', status: 'added', addStartedAt: 100, ...o }) as QueueItem
  await db.collection.put({ instanceId: 10, releaseId: 1 } as unknown as LibraryItem)
  await db.queue.bulkAdd([
    row({ release: release(1), instanceId: 10 }), // in the collection already
    row({ release: release(2), instanceId: 11 }),
    row({ release: release(3), instanceId: 9, addStartedAt: 50 }), // from an earlier run
    row({ release: release(4), status: 'ready', addStartedAt: undefined }),
  ])
  await setSetting('batchAddJob', { folderId: 1, removeFromWantlist: false, at: 100 })
  const { root } = await open()
  await eventually(() => expect(api.refresh).toHaveBeenCalled())
  expect([...api.refresh.mock.calls[0][2]].sort()).toEqual([2, 4])
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
