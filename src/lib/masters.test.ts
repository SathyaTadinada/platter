import { beforeEach, describe, expect, it } from 'vitest'
import { fakeAuth, fakeClock, json, routeFetch } from '../../tests/helpers'
import { DiscogsClient, RateLimiter } from '../api/discogs/client'
import { db, type LibraryItem } from '../db/db'
import { fetchMasterYear, originalDate, staleMasters, withOriginalYears } from './masters'

const client = (fn: typeof fetch) => {
  const k = fakeClock(Date.now())
  return new DiscogsClient(fakeAuth, fn, new RateLimiter(55, 60_000, k.now, k.sleep), k.sleep, k.now)
}
const item = (instanceId: number, masterId: number, year: number) => ({ instanceId, releaseId: instanceId, masterId, year }) as LibraryItem

beforeEach(async () => {
  await Promise.all([db.masters.clear(), db.collection.clear()])
})

describe('staleMasters', () => {
  it('lists each master once, skipping ones checked in the last month and records without one', async () => {
    const now = Date.now()
    await db.collection.bulkPut([item(1, 10, 2023), item(2, 10, 2016), item(3, 20, 0), item(4, 0, 1999), item(5, 30, 2001)])
    await db.masters.bulkPut([
      { masterId: 20, year: 2015, main: 200, at: now - 60_000 },
      { masterId: 30, year: 1973, main: 300, at: now - 31 * 24 * 60 * 60 * 1000 },
    ])
    expect((await staleMasters(now)).map((d) => d.id).sort()).toEqual([10, 30])
  })

  it('catches up years saved before dates were kept', async () => {
    const now = Date.now()
    await db.collection.bulkPut([item(1, 10, 2023), item(2, 20, 2016)])
    await db.masters.bulkPut([
      { masterId: 10, year: 1973, at: now },
      { masterId: 20, year: 2015, date: '2015-06', at: now },
    ])
    expect(await staleMasters(now)).toEqual([{ id: 10, upkeep: false }])
  })
})

describe('fetchMasterYear', () => {
  it("saves the year and its main release's date, or 0 when the master is gone", async () => {
    const { fn } = routeFetch([
      ['/masters/10', () => json({ id: 10, year: 1973, main_release: 100 })],
      ['/releases/100', () => json({ id: 100, title: 'X', released: '1973-03-24' })],
      ['/masters/11', () => json({ message: 'Master not found.' }, 404)],
    ])
    await fetchMasterYear(client(fn), 10, () => 5)
    await fetchMasterYear(client(fn), 11, () => 5)
    expect(await db.masters.toArray()).toEqual([
      { masterId: 10, year: 1973, main: 100, date: '1973-03-24', at: 5 },
      { masterId: 11, year: 0, main: 0, at: 5 },
    ])
  })

  it('keeps the date it has while the main release stays the same', async () => {
    await db.masters.put({ masterId: 10, year: 1973, main: 100, date: '1973-03-24', at: 1 })
    const { fn, calls } = routeFetch([['/masters/10', () => json({ id: 10, year: 1973, main_release: 100 })]])
    expect(await fetchMasterYear(client(fn), 10, () => 5)).toEqual({ requests: 1 })
    expect(calls).toHaveLength(1)
    expect(await db.masters.get(10)).toEqual({ masterId: 10, year: 1973, main: 100, date: '1973-03-24', at: 5 })
  })
})

describe('originalDate', () => {
  it("keeps the month or day when the year is the album's", () => {
    expect(originalDate('1973-03-24', 1973)).toBe('1973-03-24')
    expect(originalDate('1959-03-00', 1959)).toBe('1959-03')
    expect(originalDate('1978', 1978)).toBeUndefined()
    expect(originalDate('1973-00-00', 1973)).toBeUndefined()
    expect(originalDate('2016-05-01', 2014)).toBeUndefined()
    expect(originalDate(undefined, 1973)).toBeUndefined()
  })
})

describe('withOriginalYears', () => {
  it('fills in years Discogs knows and leaves the rest alone', () => {
    const out = withOriginalYears(
      [item(1, 10, 2023), item(2, 20, 2016), item(3, 0, 1999)],
      [
        { masterId: 10, year: 1973, date: '1973-03', at: 0 },
        { masterId: 20, year: 0, at: 0 },
      ],
    )
    expect(out.map((i) => i.originalYear)).toEqual([1973, undefined, undefined])
    expect(out.map((i) => i.originalDate)).toEqual(['1973-03', undefined, undefined])
  })
})
