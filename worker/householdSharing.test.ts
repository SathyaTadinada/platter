// @vitest-environment node
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import * as server from './household'
import { db, setSetting, type LibraryItem } from '../src/db/db'
import type { CloudApi } from '../src/lib/cloudApi'
import { matchFields } from '../src/lib/fields'
import {
  clearHousehold,
  householdIndex,
  householdNote,
  housemateItem,
  inHousehold,
  publishHousehold,
  publishStylus,
  pullHousehold,
  pullStylus,
  recordHref,
  SHARED,
  sharedStylus,
  startStylus,
} from '../src/lib/household'
import { logPlay } from '../src/lib/plays'
import { saveStylusSettings } from '../src/lib/stylus'
import type { CopyChoice } from '../src/lib/profile'
import { discogsSignIn } from './account'
import { deviceAccount } from './devices'

const SENT = Date.now() - 60_000 // invitations end after two weeks

const record = (id: number, extra: Partial<LibraryItem> = {}): LibraryItem => ({
  instanceId: id,
  releaseId: id * 10,
  masterId: id * 100,
  folderId: 1,
  title: `Album ${id}`,
  artist: 'Someone',
  year: 1980,
  format: 'Vinyl, LP',
  formatNames: ['Vinyl'],
  formatTags: ['LP'],
  genres: ['Jazz'],
  styles: [],
  dateAdded: '2026-01-01T00:00:00-08:00',
  rating: 0,
  fields: {},
  ...extra,
})

const media = { id: 1, name: 'Media Condition', type: 'dropdown' as const, position: 1, public: false, options: ['Mint (M)', 'Good (G)'] }
const rating: CopyChoice = { details: ['rating'], fields: [] }

// Ana and Ben, in a household on the real server. This browser is each of Ana's devices in turn.
async function home() {
  const d1 = testDB()
  const person = async (id: number, username: string) => {
    const { device } = await discogsSignIn(d1, { id, username }, true, 1)
    const account = await deviceAccount(d1, device!, 1)
    const api = {
      household: () => server.state(d1, account),
      householdRows: (who: string, after: number) => server.rows(d1, account, who, after),
      publishHousehold: (rows: server.HouseholdRow[], picture?: string) => server.publish(d1, account, rows, picture, clock),
      setSharing: (s: server.Sharing) => server.setSharing(d1, account, s),
      householdStylus: () => server.stylus(d1, account),
      saveStylus: (x: Parameters<CloudApi['saveStylus']>[0]) => server.saveStylus(d1, account, x, clock),
      leaveHousehold: () => server.leave(d1, account),
    } as unknown as CloudApi
    return { account, api }
  }
  const [ana, ben] = [await person(1, 'ana'), await person(2, 'ben')]
  await server.invite(d1, ana.account, 'ben', SENT + 10)
  await server.respond(d1, ben.account, (await server.state(d1, ben.account)).invites[0].id, true, SENT + 20)
  const live = async () => (await server.rows(d1, ben.account, 'ana', 0)).rows.flatMap((r) => (r.value ? [Number(r.key)] : [])).sort()
  return { d1, ana, ben, live }
}

let clock = 1000
// loads a collection from Discogs on this device at a time
async function load(items: LibraryItem[], at: number) {
  await db.collection.clear()
  await db.collection.bulkPut(items)
  await setSetting('collectionSyncedAt', at)
}
const send = async (api: CloudApi, options: Parameters<typeof publishHousehold>[2] = {}) =>
  publishHousehold(api, await api.household(), options, clock)

beforeEach(async () => {
  clock = 1000
  await Promise.all([db.collection.clear(), db.settings.clear(), db.housemates.clear(), db.plays.clear()])
})

describe('sending your records', () => {
  it('sends only what changed', async () => {
    const { ana, live } = await home()
    await load([record(1), record(2)], 900)
    expect(await send(ana.api)).toBe(2)
    expect(await send(ana.api)).toBe(0)
    await db.collection.delete(1)
    await db.collection.put(record(3))
    expect(await send(ana.api)).toBe(2)
    expect(await live()).toEqual([2, 3])
  })

  it('never takes down what another device added when this one’s collection is older', async () => {
    const { ana, live } = await home()
    clock = 2000
    await load([record(1), record(2)], 1900)
    await send(ana.api)

    // another device, last loaded before that, without record 2
    await db.settings.delete(SHARED)
    await load([record(1)], 1000)
    clock = 2100
    await send(ana.api)
    expect(await live()).toEqual([1, 2])
    // something added there still goes straight up
    await db.collection.put(record(3))
    await send(ana.api)
    expect(await live()).toEqual([1, 2, 3])
    // and once it's caught up, records that are really gone go
    await load([record(1), record(3)], 2200)
    clock = 2300
    await send(ana.api)
    expect(await live()).toEqual([1, 3])
  })

  it('carries on after being cut off partway', async () => {
    const { d1, ana } = await home()
    await load(
      Array.from({ length: 450 }, (_, i) => record(i + 1)),
      900,
    )
    const records = async () => (await server.state(d1, ana.account)).members[0].records
    // the first reply gets lost, then the connection goes after one more
    let n = 0
    const flaky = {
      ...ana.api,
      publishHousehold: async (rows: server.HouseholdRow[]) => {
        if (++n === 3) throw new Error('offline')
        const reply = await ana.api.publishHousehold(rows)
        if (n === 1) throw new Error('no reply')
        return reply
      },
    } as CloudApi
    await expect(send(flaky)).rejects.toThrow()
    clock = 5000
    await expect(send(flaky)).rejects.toThrow()
    await send(ana.api)
    expect(await records()).toBe(450)
  })

  it('leaves out hidden crates and unpicked details, straight away', async () => {
    const { d1, ana, ben, live } = await home()
    await load([record(1, { rating: 4, fields: { 1: 'Mint (M)' } }), record(2, { folderId: 7 })], 900)
    const value = async () => JSON.parse((await server.rows(d1, ben.account, 'ana', 0)).rows.find((r) => r.key === '1')!.value!)
    await send(ana.api)
    expect((await value()).copy).toBeUndefined()
    expect(await value()).not.toHaveProperty('folderId')

    await ana.api.setSharing({ details: ['rating'], hiddenCrates: [7] })
    await send(ana.api, { choice: rating, now: true })
    expect((await value()).copy).toEqual({ rating: 4 })
    expect(await live()).toEqual([1])
  })

  it('starts over after leaving and coming back', async () => {
    const { d1, ana, ben, live } = await home()
    await load([record(1)], 900)
    await send(ana.api)
    await ana.api.leaveHousehold()
    await server.invite(d1, ben.account, 'ana', SENT + 30)
    await server.respond(d1, ana.account, (await ana.api.household()).invites[0].id, true, SENT + 40)
    expect(await send(ana.api)).toBe(1)
    expect(await live()).toEqual([1])
  })
})

describe('keeping theirs', () => {
  const pull = async (api: CloudApi) => pullHousehold(api, await api.household())
  const kept = async () => (await db.housemates.toArray()).map((h) => `${h.owner} ${h.instanceId}`).sort()

  it('follows changes, and lets go of someone who leaves', async () => {
    const { ana, ben } = await home()
    await load([record(1), record(2)], 900)
    await send(ana.api)
    await pull(ben.api)
    expect(await kept()).toEqual(['ana 1', 'ana 2'])
    await db.collection.delete(1)
    await send(ana.api)
    await pull(ben.api)
    expect(await kept()).toEqual(['ana 2'])
    await ana.api.leaveHousehold()
    await pull(ben.api)
    expect(await kept()).toEqual([])
  })

  it('saves nothing once signed out', async () => {
    const { ana, ben } = await home()
    await load([record(1)], 900)
    await send(ana.api)
    await pullHousehold(ben.api, await ben.api.household(), () => false)
    await clearHousehold()
    expect(await kept()).toEqual([])
  })
})

describe('showing theirs', () => {
  const { folderId: _f, rating: _r, fields: _x, ...rest } = record(5)

  it('puts their details under your own fields, and never their plays', () => {
    const fields = [media, { ...media, id: 8, name: 'Play Count', type: 'textarea' as const, options: undefined }] as Parameters<
      typeof matchFields
    >[0]
    const item = housemateItem(
      {
        ...rest,
        owner: 'ben',
        copy: {
          rating: 5,
          fields: [
            ['Vinyl grade', 'Good (G)', 'mediaCondition'],
            ['Play Count', '9', 'playCount'],
          ],
        },
      },
      fields,
      matchFields(fields),
    )
    expect(item).toMatchObject({ owner: 'ben', rating: 5, fields: { 1: 'Good (G)' } })
    expect(recordHref(item)).toBe('/release/50?home=ben&copy=5')
  })

  it('says who has a release, or another pressing of it', () => {
    const index = householdIndex([
      { owner: 'ben', releaseId: 1, masterId: 9 },
      { owner: 'cat', releaseId: 2, masterId: 9 },
      { owner: 'dan', releaseId: 1, masterId: 9 },
    ])
    expect(householdNote(inHousehold(index, 1, 9))).toBe('ben and dan have this')
    expect(householdNote(inHousehold(index, 2, 9))).toBe('cat has this')
    expect(householdNote(inHousehold(index, 3, 9))).toBe('ben, cat, and dan have another pressing')
    expect(householdNote(inHousehold(index, 4, 0))).toBeUndefined()
  })

  it('logs a play of theirs without touching either collection', async () => {
    const play = await logPlay(record(5, { owner: 'ben' }), { count: 8, last: 9 })
    expect(await db.plays.get(play.id!)).toMatchObject({ instanceId: 5, releaseId: 50 })
    expect(await db.collection.count()).toBe(0)
    expect(await db.unsent.count()).toBe(0)
  })
})

it('counts a shared stylus for everyone who turns it on, until they stop or leave', async () => {
  const { ana, ben } = await home()
  const day = (d: number) => new Date(2026, 5, d, 12).getTime()
  const play = (d: number) => db.plays.add({ instanceId: 1, releaseId: 10, at: day(d), before: {} })
  const pull = async (api: CloudApi) => {
    await pullStylus(api, await api.household())
    return sharedStylus()
  }
  await db.lengths.put({ releaseId: 10, seconds: 1800, estimated: false, at: 1 })
  await play(1)
  await play(2)
  await saveStylusSettings({ since: day(1), lifespan: 800, name: 'Ortofon', price: 90, currency: 'EUR', past: [{ until: day(1) }] })
  await startStylus(ana.api)
  expect(await pull(ana.api)).toMatchObject({ fitted: day(1), lifespan: 800, people: [] })
  await expect(ben.api.householdStylus()).rejects.toMatchObject({ status: 404 }) // not his to see yet

  // ben takes on the one already there, not his own
  await ben.api.saveStylus({ on: true, days: { '2026-06-03': [3600, 1] }, settings: { fitted: null, lifespan: 5 } })
  expect(await ben.api.householdStylus()).toEqual({
    fitted: day(1),
    lifespan: 800,
    details: { name: 'Ortofon', price: 90, currency: 'EUR' }, // not the one she had before
    people: [{ username: 'ana', days: { '2026-06-01': [1800, 1], '2026-06-02': [1800, 1] } }],
  })
  expect((await pull(ana.api))!.people[0].days).toEqual({ '2026-06-03': [3600, 1] })

  // another play goes up, and a new stylus is new for both
  await play(4)
  await publishStylus(ana.api, await ana.api.household())
  const past = [{ name: 'Ortofon', since: day(1), until: day(4) }]
  await ben.api.saveStylus({ settings: { fitted: day(4), lifespan: 1000, details: { name: 'Shure', past } } })
  expect((await ben.api.householdStylus()).people[0].days).toHaveProperty('2026-06-04')
  expect(await pull(ana.api)).toMatchObject({ fitted: day(4), lifespan: 1000, details: { name: 'Shure', past } })
  // an older app doesn't send the rest, which stays
  await ben.api.saveStylus({ settings: { fitted: day(4), lifespan: 900 } })
  expect(await pull(ana.api)).toMatchObject({ lifespan: 900, details: { name: 'Shure' } })
  await expect(ben.api.saveStylus({ settings: { fitted: 1, lifespan: 1, details: { price: -1 } } })).rejects.toMatchObject({ status: 400 })

  // turned off, so another device can't send more, and it's gone from here
  await ana.api.saveStylus({ on: false })
  await ana.api.saveStylus({ days: { '2026-06-05': [1, 1] } })
  expect(await pull(ana.api)).toBeUndefined()
  expect((await ben.api.householdStylus()).people).toEqual([])
  await ben.api.leaveHousehold()
  expect((await ana.api.household()).members).toEqual([])
  await expect(ana.api.saveStylus({ on: true, days: {}, settings: { fitted: null, lifespan: 1 } })).rejects.toMatchObject({ status: 409 })
})
