import { beforeEach, describe, expect, it, vi } from 'vitest'
import search from '../../tests/fixtures/search-barcode.json'
import { DiscogsError, OfflineError } from '../api/discogs/client'
import type { CollectionField, SearchResponse } from '../api/discogs/types'
import { db, type LibraryItem } from '../db/db'
import { parseDiscogsExport, planImport } from './csv'
import type { LookupResult } from './lookup'
import { matchFields } from './fields'
import {
  addReady,
  applyBatchDetails,
  chooseRelease,
  enqueueBarcode,
  enqueueCsv,
  enqueueFromProfile,
  lookupPending,
  planFills,
  requestsFor,
  resetInterrupted,
  retryFailed,
  waitingInBatch,
  type AddDeps,
} from './queue'

const results = (search as SearchResponse).results

const deps = (over: Partial<AddDeps> = {}): AddDeps => ({
  addToFolder: vi.fn(async () => 777),
  setField: vi.fn(async () => null),
  setRating: vi.fn(async () => null),
  removeWant: vi.fn(async () => null),
  ownedInstances: vi.fn(async () => []),
  ...over,
})

const addOpts = { folderId: 1, removeFromWantlist: false, wants: new Set<number>() }

beforeEach(async () => {
  await db.queue.clear()
  await db.collection.clear()
  await db.wants.clear()
})

describe('lookupPending', () => {
  it('resolves one match, asks about several, and notes misses', async () => {
    await enqueueBarcode('111', 'scan', 1)
    await enqueueBarcode('222', 'scan', 2)
    await enqueueBarcode('333', 'scan', 3)
    const answers: Record<string, LookupResult> = {
      '111': { kind: 'discogs', barcode: '111', results: [results[0]] },
      '222': { kind: 'discogs', barcode: '222', results },
      '333': { kind: 'none', barcode: '333', mb: [{ mbid: 'x', artist: 'Someone', title: 'Something' }] },
    }
    const progress: number[] = []
    expect(await lookupPending(async (b) => answers[b], { onProgress: (d) => progress.push(d) })).toBe('done')

    const q = await db.queue.orderBy('createdAt').toArray()
    expect(q.map((i) => i.status)).toEqual(['ready', 'choose', 'notfound'])
    expect(q[0].release).toMatchObject({ id: results[0].id, artist: 'Genesis' })
    expect(q[1].candidates).toHaveLength(results.length)
    expect(q[2].guess).toBe('Someone – Something')
    expect(progress.at(-1)).toBe(3)
  })

  it('stops and keeps the scan pending when offline', async () => {
    await enqueueBarcode('111', 'scan')
    expect(
      await lookupPending(async () => {
        throw new OfflineError()
      }),
    ).toBe('offline')
    expect((await db.queue.toArray())[0].status).toBe('pending')
  })

  it('marks other errors as failed, and retry puts them back', async () => {
    await enqueueBarcode('111', 'scan')
    await lookupPending(async () => {
      throw new Error('boom')
    })
    expect((await db.queue.toArray())[0]).toMatchObject({ status: 'failed', error: 'boom' })
    await retryFailed()
    expect((await db.queue.toArray())[0].status).toBe('pending')
  })
})

describe('addReady', () => {
  it('adds, writes fields and rating, and fills in the library', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await db.queue.update(id, { fields: { 3: 'note' }, rating: 4 })
    const d = deps()
    expect(await addReady(d, addOpts)).toEqual({ end: 'done', added: 1, failed: 0, missing: [] })
    expect(d.addToFolder).toHaveBeenCalledWith(1, results[0].id)
    expect(d.setField).toHaveBeenCalledWith({ folderId: 1, releaseId: results[0].id, instanceId: 777 }, 3, 'note')
    expect(d.setRating).toHaveBeenCalledWith(expect.anything(), 4)
    expect((await db.queue.get(id))?.status).toBe('added')
    expect(await db.collection.get(777)).toMatchObject({ releaseId: results[0].id })
  })

  it('counts down the Discogs requests the rest of the batch needs', async () => {
    const a = await enqueueBarcode('111', 'scan', 1)
    const b = await enqueueBarcode('222', 'scan', 2)
    await chooseRelease(a, results[0])
    await chooseRelease(b, results[1])
    await db.queue.update(a, { fields: { 3: 'note', 7: 'Shelf 1' }, rating: 4 })
    const item = (await db.queue.get(a))!
    expect(requestsFor(item, addOpts)).toBe(4)
    expect(requestsFor(item, { removeFromWantlist: true, wants: new Set([results[0].id]) })).toBe(5)
    expect(requestsFor({ ...item, instanceId: 9, fill: true }, addOpts)).toBe(3)
    const left: (number | undefined)[] = []
    await addReady(deps(), { ...addOpts, onProgress: (_d, _t, l) => left.push(l) })
    expect(left).toEqual([5, 1, 0])
  })

  it('lists records added without a search result, to fetch afterwards', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await db.queue.update(id, { raw: undefined })
    const r = await addReady(deps(), addOpts)
    expect(r.missing).toEqual([results[0].id])
    expect(await db.collection.count()).toBe(0)
  })

  it('names the details that had nowhere to go', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await db.queue.update(id, { dropped: ['Purchase Price', 'Notes'] })
    await addReady(deps(), addOpts)
    expect((await db.queue.get(id))?.warning).toBe('Added, but some details didn’t save: Purchase Price, Notes.')
  })

  it('keeps the record when a field fails, with a warning', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await db.queue.update(id, { fields: { 3: 'note' } })
    await addReady(deps({ setField: async () => Promise.reject(new Error('bad value')) }), addOpts)
    expect(await db.queue.get(id)).toMatchObject({ status: 'added', warning: expect.stringContaining('bad value') })
  })

  it('removes wantlist entries when asked', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await db.wants.put({ releaseId: results[0].id, masterId: 0 })
    const d = deps()
    await addReady(d, { ...addOpts, removeFromWantlist: true, wants: new Set([results[0].id]) })
    expect(d.removeWant).toHaveBeenCalledWith(results[0].id)
    expect(await db.wants.count()).toBe(0)
  })

  it("doesn't add twice after an interruption", async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    const started = Date.now() - 5_000
    await db.queue.update(id, { status: 'adding', addStartedAt: started })
    await resetInterrupted()
    const d = deps({ ownedInstances: async () => [{ instance_id: 555, folder_id: 1, date_added: new Date(started + 1000).toISOString() }] })
    await addReady(d, addOpts)
    expect(d.addToFolder).not.toHaveBeenCalled()
    expect((await db.queue.get(id))?.instanceId).toBe(555)
  })

  it('stops, and says why, when a record can’t be claimed', async () => {
    for (const [i, r] of results.slice(0, 2).entries()) await chooseRelease(await enqueueBarcode(`${i}`, 'scan', i), r)
    const claim = async () => {
      throw new Error('No.')
    }
    expect(await addReady(deps(), { ...addOpts, claim })).toMatchObject({ end: 'offline', added: 0, reason: 'No.' })
    expect((await db.queue.toArray()).map((i) => i.status)).toEqual(['ready', 'ready'])
  })

  it('takes only a copy of its own on a retry', async () => {
    const [a, b, c] = [await enqueueBarcode('1', 'scan', 1), await enqueueBarcode('2', 'scan', 2), await enqueueBarcode('3', 'scan', 3)]
    for (const id of [a, b, c]) await chooseRelease(id, results[0])
    const at = Date.now() - 5_000
    const copy = { instance_id: 601, folder_id: 1, date_added: new Date(at).toISOString() }
    // another row's copy, and an add with no answer
    await db.queue.update(a, { status: 'added', instanceId: 601 })
    await db.queue.update(b, { addStartedAt: at })
    await db.queue.delete(c)
    const d = deps({ ownedInstances: vi.fn(async () => [copy]) })
    await addReady(d, addOpts)
    expect((await db.queue.get(b))?.instanceId).toBe(777)

    // one Discogs turned down has nothing to look for
    const e = await enqueueBarcode('4', 'scan', 4)
    await chooseRelease(e, results[1])
    const no = async () => {
      throw new DiscogsError(422, 'No.')
    }
    await addReady(deps({ addToFolder: no }), addOpts)
    await retryFailed()
    const again = deps({ ownedInstances: vi.fn(async () => [{ ...copy, instance_id: 602 }]) })
    await addReady(again, addOpts)
    expect(again.ownedInstances).not.toHaveBeenCalled()
    expect((await db.queue.get(e))?.instanceId).toBe(777)
  })

  it('adds each record once when two tabs run the same batch', async () => {
    for (const [i, r] of results.slice(0, 2).entries()) await chooseRelease(await enqueueBarcode(`${i}`, 'scan', i), r)
    let next = 700
    const d = deps({ addToFolder: vi.fn(async () => ++next) })
    const runs = await Promise.all([addReady(d, addOpts), addReady(d, addOpts)])
    expect(d.addToFolder).toHaveBeenCalledTimes(2)
    expect(runs[0].added + runs[1].added).toBe(2)
  })

  it('leaves out a record taken off the batch while it was running', async () => {
    const [a, b] = [await enqueueBarcode('111', 'scan', 1), await enqueueBarcode('222', 'scan', 2)]
    await chooseRelease(a, results[0])
    await chooseRelease(b, results[1])
    const d = deps({ addToFolder: vi.fn(async () => (await db.queue.delete(b), 777)) })
    expect((await addReady(d, addOpts)).added).toBe(1)
    expect(d.addToFolder).toHaveBeenCalledTimes(1)
  })

  it('pauses when offline and leaves the item ready', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    const r = await addReady(
      deps({
        addToFolder: async () => {
          throw new OfflineError()
        },
      }),
      addOpts,
    )
    expect(r.end).toBe('offline')
    expect(r.reason).toBe('Discogs isn’t answering right now.')
    expect((await db.queue.get(id))?.status).toBe('ready')
  })
})

describe('applyBatchDetails', () => {
  const fields = [
    { id: 1, name: 'Media Condition', type: 'dropdown', position: 1, public: false, options: ['Mint (M)', 'Very Good Plus (VG+)'] },
    { id: 3, name: 'Notes', type: 'textarea', position: 3, public: false },
    { id: 7, name: 'Location', type: 'textarea', position: 7, public: false },
  ] as CollectionField[]

  it('combines shared and per-record details into field values', async () => {
    const a = await enqueueBarcode('111', 'scan', 1)
    const b = await enqueueBarcode('222', 'scan', 2)
    await chooseRelease(a, results[0])
    await chooseRelease(b, results[1])
    await db.queue.update(b, { meta: { mediaCondition: 'Very Good Plus (VG+)', location: 'Crate B', price: '8' } })

    await applyBatchDetails({ store: 'Amoeba', location: 'Shelf 1' }, matchFields(fields), 'USD')

    expect((await db.queue.get(a))?.fields).toEqual({ 3: 'Bought from Amoeba', 7: 'Shelf 1' })
    const fb = (await db.queue.get(b))?.fields
    expect(fb?.[1]).toBe('Very Good Plus (VG+)')
    expect(fb?.[7]).toBe('Crate B') // the record's own value wins
    expect(fb?.[3]).toMatch(/^Bought from Amoeba for .*8\.00$/)
  })

  it('keeps the saved details on the new collection item', async () => {
    const id = await enqueueBarcode('111', 'scan')
    await chooseRelease(id, results[0])
    await applyBatchDetails({ location: 'Shelf 1' }, matchFields(fields), 'USD')
    await addReady(deps(), addOpts)
    expect((await db.collection.get(777))?.fields).toEqual({ 7: 'Shelf 1' })
  })
})

describe('enqueueCsv', () => {
  it('queues rows ready to add, with folders and valid field values', async () => {
    const fields = [
      { id: 1, name: 'Media Condition', type: 'dropdown', position: 1, public: false, options: ['Mint (M)'] },
      { id: 3, name: 'Notes', type: 'textarea', position: 3, public: false },
    ] as CollectionField[]
    const parsed = parseDiscogsExport(
      'release_id,Artist,Title,CollectionFolder,Rating,Collection Media Condition,Collection Notes\n' +
        '1,A,One,Shelf,3,Mint (M),hello\n' +
        '2,B,Two,Elsewhere,,Not a grade,\n',
    )
    const plan = planImport(parsed, fields, [{ id: 7, name: 'Shelf', count: 0 }])
    expect(await enqueueCsv(parsed.rows, plan)).toBe(2)
    const [a, b] = await db.queue.orderBy('createdAt').toArray()
    expect(a).toMatchObject({ status: 'ready', source: 'csv', folderId: 7, rating: 3, fields: { 1: 'Mint (M)', 3: 'hello' } })
    expect(a.release).toMatchObject({ id: 1, artist: 'A', title: 'One' })
    // unknown folder falls back to the batch folder; a value the dropdown doesn't have is dropped
    expect(b.folderId).toBeUndefined()
    expect(b.fields).toEqual({})
  })

  it("keeps album years from Platter's own export, without replacing ones it has", async () => {
    await db.masters.clear()
    await db.masters.put({ masterId: 20, year: 1999, at: 1 })
    const parsed = parseDiscogsExport(
      'release_id,Artist,Title,master_id,Original Year,Original Date\n1,A,One,10,1973,1973-03-24\n2,B,Two,20,2001,\n3,C,Three,,,\n',
    )
    expect(parsed.rows.map((r) => [r.masterId, r.originalYear])).toEqual([
      [10, 1973],
      [20, 2001],
      [undefined, undefined],
    ])
    await enqueueCsv(parsed.rows, planImport(parsed, [], []), 5)
    expect(await db.masters.orderBy('masterId').toArray()).toEqual([
      { masterId: 10, year: 1973, date: '1973-03-24', at: 5 },
      { masterId: 20, year: 1999, at: 1 },
    ])
  })
})

describe('filling in copies already in the collection', () => {
  const fields = [
    { id: 1, name: 'Media Condition', type: 'dropdown', position: 1, public: false, options: ['Mint (M)', 'Very Good (VG)'] },
    { id: 3, name: 'Notes', type: 'textarea', position: 3, public: false },
  ] as CollectionField[]
  const parsed = parseDiscogsExport(
    'release_id,Artist,Title,Rating,Collection Media Condition,Collection Notes\n' +
      '1,A,One,4,Mint (M),from the file\n' +
      '1,A,One,5,Mint (M),second copy\n' +
      '2,B,Two,3,Very Good (VG),\n' +
      '3,C,Three,,,\n',
  )
  const plan = planImport(parsed, fields, [])
  const copy = (instanceId: number, releaseId: number, more: Partial<LibraryItem> = {}) =>
    ({
      instanceId,
      releaseId,
      folderId: 4,
      title: 'T',
      artist: 'A',
      year: 0,
      format: '',
      rating: 0,
      fields: {},
      dateAdded: '2026-01-01',
      ...more,
    }) as LibraryItem

  it("fills only what's empty, never what's set, pairing rows with copies in order", () => {
    const fills = planFills(parsed.rows, plan, [
      copy(10, 1, { fields: { 3: 'mine' }, dateAdded: '2026-01-01' }),
      copy(11, 1, { rating: 2, dateAdded: '2026-02-01' }),
      copy(20, 2, { rating: 5, fields: { 1: 'Mint (M)' } }),
      copy(30, 3),
    ])
    // the first copy keeps its notes and gets a condition and rating; the second keeps its rating
    expect(fills.map((f) => [f.instanceId, f.fields, f.rating])).toEqual([
      [10, { 1: 'Mint (M)' }, 4],
      [11, { 1: 'Mint (M)', 3: 'second copy' }, undefined],
    ])
    expect(fills[0]).toMatchObject({ fill: true, status: 'ready', folderId: 4, release: { id: 1 } })
  })

  it("takes the file's values where they differ when asked, keeping the old ones to show", () => {
    const copies = [copy(10, 1, { rating: 2, fields: { 1: 'Very Good (VG)', 3: 'from the file' } })]
    expect(planFills(parsed.rows, plan, copies)).toEqual([])
    const [fill] = planFills(parsed.rows, plan, copies, { replace: true })
    // notes already match, so only the condition and rating change
    expect(fill).toMatchObject({ fields: { 1: 'Mint (M)' }, rating: 4, was: { fields: { 1: 'Very Good (VG)' }, rating: 2 } })
  })

  it('saves to the copy without adding one, and updates it here', async () => {
    await db.collection.put(copy(10, 1, { fields: { 3: 'mine' } }))
    const [fill] = planFills(parsed.rows, plan, [copy(10, 1, { fields: { 3: 'mine' } })])
    const id = (await db.queue.add(fill)) as number
    const d = deps()
    await addReady(d, { ...addOpts, removeFromWantlist: true, wants: new Set([1]) })
    expect(d.addToFolder).not.toHaveBeenCalled()
    expect(d.removeWant).not.toHaveBeenCalled()
    expect(d.setField).toHaveBeenCalledWith({ folderId: 4, releaseId: 1, instanceId: 10 }, 1, 'Mint (M)')
    expect((await db.queue.get(id))?.status).toBe('added')
    expect(await db.collection.get(10)).toMatchObject({ rating: 4, fields: { 1: 'Mint (M)', 3: 'mine' } })
  })

  it('knows what is already waiting in the batch', async () => {
    await enqueueCsv(parsed.rows.slice(2, 3), plan)
    await db.queue.add({ ...planFills(parsed.rows, plan, [copy(10, 1)])[0] })
    const waiting = await waitingInBatch()
    expect([...waiting.releases]).toEqual([2])
    expect([...waiting.copies]).toEqual([10])
  })
})

describe('enqueueFromProfile', () => {
  const picked = [
    { id: 10, title: 'Rumours', artist: 'Fleetwood Mac', year: 1977 },
    { id: 20, title: 'Tusk', artist: 'Fleetwood Mac' },
    { id: 30, title: 'Mirage', artist: 'Fleetwood Mac' },
  ]

  it('brings over what was picked from their copy of each', async () => {
    await enqueueFromProfile(
      [
        { id: 10, title: 'Rumours', artist: 'Fleetwood Mac' },
        { id: 11, title: 'Tusk', artist: 'Fleetwood Mac' },
      ],
      'someone',
      {
        details: (id): { fields: Record<number, string>; rating?: number } =>
          id === 10 ? { fields: { 1: 'Mint (M)' }, rating: 4 } : { fields: {} },
      },
    )
    const [a, b] = await db.queue.orderBy('createdAt').toArray()
    expect(a).toMatchObject({ fields: { 1: 'Mint (M)' }, rating: 4, from: 'someone' })
    expect(b.fields).toEqual({})
    expect(b.rating).toBeUndefined()
  })

  it('adds them ready to go, marked with whose profile they came from', async () => {
    expect(await enqueueFromProfile(picked, 'someone')).toBe(3)
    const queued = await db.queue.orderBy('createdAt').toArray()
    expect(queued.map((q) => [q.release?.title, q.status, q.from, q.source])).toEqual([
      ['Rumours', 'ready', 'someone', 'csv'],
      ['Tusk', 'ready', 'someone', 'csv'],
      ['Mirage', 'ready', 'someone', 'csv'],
    ])
    expect(queued[0].release?.year).toBe('1977')
  })

  it('skips what is already in the collection unless another copy is wanted, and what is waiting', async () => {
    await db.collection.put({ instanceId: 1, releaseId: 10 } as LibraryItem)
    await enqueueFromProfile([picked[1]], 'someone')
    expect(await enqueueFromProfile(picked, 'someone')).toBe(1)
    expect((await db.queue.toArray()).map((q) => q.release?.id).sort()).toEqual([20, 30])

    expect(await enqueueFromProfile(picked, 'someone', { copies: true })).toBe(1)
    expect((await db.queue.toArray()).map((q) => q.release?.id).sort()).toEqual([10, 20, 30])
  })
})
