import { beforeEach, describe, expect, it } from 'vitest'
import { listensFor, parseDuration } from '../api/listenbrainz'
import type { Release } from '../api/discogs/types'
import { db, type LibraryItem } from '../db/db'
import { matchFields } from './fields'
import {
  latch,
  listening,
  listeningStats,
  logPlay,
  nextPlayValues,
  noticedPlays,
  pickToPlay,
  playFields,
  trimPlays,
  undoPlay,
  type Play,
} from './plays'

const item = (instanceId: number, fields: Record<number, string> = {}) =>
  ({ instanceId, releaseId: instanceId * 10, fields }) as LibraryItem
const play = (instanceId: number, at: number): Play => ({ instanceId, releaseId: instanceId * 10, at, before: {} })
const ids = { count: 8, last: 9 }
const day = (s: string) => Date.parse(`${s}T12:00`)

describe('nextPlayValues', () => {
  it('bumps the count and sets today', () => {
    expect(nextPlayValues(item(1, { 8: '4' }), ids, day('2026-10-14'))).toEqual({ 8: '5', 9: '2026-10-14' })
    expect(nextPlayValues(item(1, { 8: 'lots' }), ids, day('2026-10-14'))[8]).toBe('1')
  })

  it('skips fields that are not set up', () => {
    expect(nextPlayValues(item(1), { last: 9 }, day('2026-10-14'))).toEqual({ 9: '2026-10-14' })
  })
})

describe('playFields', () => {
  it('tells loading apart from fields that are missing', () => {
    expect(playFields(null)).toBeNull()
    expect(playFields([])).toEqual({ count: undefined, last: undefined })
    const field = (id: number, name: string) => ({ id, name, type: 'textarea' as const, position: id, public: false })
    expect(playFields(matchFields([field(8, 'Play Count'), field(9, 'Last Played')]))).toEqual(ids)
  })
})

describe('latch', () => {
  it('holds a play logged early until the field ids are known', async () => {
    const fields = latch<{ count?: number; last?: number }>()
    const early = fields.get()
    let got: unknown
    early.then((v) => (got = v))
    await Promise.resolve()
    expect(got).toBeUndefined()
    fields.set(ids)
    expect(await early).toEqual(ids)
    expect(await fields.get()).toEqual(ids)
    fields.clear()
    const again = fields.get()
    fields.set({ last: 9 })
    expect(await again).toEqual({ last: 9 })
  })
})

describe('listening', () => {
  it('combines Discogs fields with the local log', () => {
    const rows = listening(
      [item(1, { 8: '7', 9: '2025-01-01' }), item(2), item(3, { 9: '2026-09-01' })],
      [play(2, day('2026-10-10')), play(2, day('2026-10-12')), play(1, day('2026-10-01'))],
      ids,
    )
    expect(rows.map((r) => [r.item.instanceId, r.count, r.last])).toEqual([
      [1, 7, day('2026-10-01')],
      [2, 2, day('2026-10-12')],
      [3, 0, day('2026-09-01')],
    ])
  })
})

describe('undoPlay', () => {
  it('takes back plays in any order', async () => {
    const start = { 8: '2', 9: '2026-01-05' }
    const day = (n: number) => new Date(2026, 1, n, 12).getTime()
    const ids = { count: 8, last: 9 }
    const now = async () => (await db.collection.get(1))!
    for (const order of [
      [0, 1, 2],
      [1, 2, 0],
      [2, 0, 1],
      [1, 0, 2],
    ]) {
      await db.plays.clear()
      await db.collection.put({ instanceId: 1, releaseId: 1, folderId: 1, fields: start } as unknown as LibraryItem)
      const plays: Play[] = []
      for (const n of [1, 2, 3]) plays.push(await logPlay(await now(), ids, day(n)))
      expect((await now()).fields).toEqual({ 8: '5', 9: '2026-02-03' })
      let left = [0, 1, 2]
      for (const i of order) {
        await undoPlay(plays[i], ids)
        left = left.filter((x) => x !== i)
        const last = left.length ? `2026-02-0${left.at(-1)! + 1}` : start[9]
        expect((await now()).fields).toEqual({ 8: String(2 + left.length), 9: last })
      }
      expect(await db.plays.count()).toBe(0)
    }
  })
})

describe('taking back an older play', () => {
  const ids = { count: 8, last: 9 }
  const put = (fields: Record<number, string>) =>
    db.collection.put({ instanceId: 1, releaseId: 10, folderId: 1, fields } as unknown as LibraryItem)
  const fields = async () => (await db.collection.get(1))!.fields

  beforeEach(async () => {
    await db.plays.clear()
    await db.plays.bulkAdd([play(1, day('2026-10-01')), play(1, day('2026-10-10'))])
  })

  it('goes back to the date of the one before it', async () => {
    await put({ 8: '2', 9: '2026-10-10' })
    await undoPlay((await db.plays.orderBy('at').last())!, ids)
    expect(await fields()).toEqual({ 8: '1', 9: '2026-10-01' })
  })

  it('leaves a date that was changed since', async () => {
    await put({ 8: '5', 9: '2026-12-01' })
    await undoPlay((await db.plays.orderBy('at').last())!, ids)
    expect(await fields()).toEqual({ 8: '4', 9: '2026-12-01' })
  })
})

describe('sides logged one at a time', () => {
  const HOUR = 60 * 60 * 1000
  const start = day('2026-12-20')
  const side = (at: number, ...sides: string[]): Play => ({ ...play(1, at), sides, seconds: 1200 })
  const count = (...plays: Play[]) => listening([item(1)], plays, ids)[0].count

  it('count as one play until a side repeats, the whole record is played, or a day passes', () => {
    expect(count(side(start, 'A'), side(start + HOUR, 'B'))).toBe(1)
    expect(count(side(start, 'A', 'B'), side(start + HOUR, 'C'), side(start + 2 * HOUR, 'D'))).toBe(1)
    expect(count(side(start, 'A'), side(start + HOUR, 'B'), side(start + 2 * HOUR, 'A'))).toBe(2)
    expect(count(side(start, 'A'), play(1, start + HOUR), side(start + 2 * HOUR, 'B'))).toBe(3)
    expect(count(side(start, 'A'), side(start + 25 * HOUR, 'B'))).toBe(2)
  })

  it('raise the count on Discogs once, and undo in any order', async () => {
    const now = async () => (await db.collection.get(1))!
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      await db.plays.clear()
      await db.collection.put({ instanceId: 1, releaseId: 1, folderId: 1, fields: {} } as unknown as LibraryItem)
      const plays: Play[] = []
      for (const s of ['A', 'B']) plays.push(await logPlay(await now(), ids, start + plays.length * HOUR, { sides: [s], seconds: 1200 }))
      expect((await now()).fields[8]).toBe('1')
      await undoPlay(plays[order[0]], ids)
      expect((await now()).fields[8]).toBe('1')
      await undoPlay(plays[order[1]], ids)
      expect((await now()).fields[8]).toBe('')
    }
  })

  it('stay in the log when the count on Discogs is for the whole play', async () => {
    await db.plays.clear()
    await db.plays.bulkAdd([side(start, 'A'), side(start + HOUR, 'B')])
    expect(await trimPlays([item(1, { 8: '1' })], ids)).toBe(0)
    expect(await trimPlays([item(1, { 8: '0' })], ids)).toBe(2)
  })
})

describe('trimPlays', () => {
  beforeEach(() => db.plays.clear())

  it('drops the newest plays beyond the count on Discogs', async () => {
    await db.plays.bulkAdd([play(1, day('2026-10-01')), play(1, day('2026-10-10')), play(1, day('2026-10-17')), play(2, day('2026-10-17'))])
    // turned down to 1 on Discogs; record 2's count was cleared to 0
    expect(await trimPlays([item(1, { 8: '1' }), item(2, { 8: '0' })], ids)).toBe(3)
    expect((await db.plays.toArray()).map((p) => [p.instanceId, p.at])).toEqual([[1, day('2026-10-01')]])
  })

  it('keeps one with a note over one without', async () => {
    await db.plays.bulkAdd([play(1, day('2026-10-01')), { ...play(1, day('2026-10-10')), note: 'With Sam' }])
    await trimPlays([item(1, { 8: '1' })], ids)
    expect((await db.plays.toArray()).map((p) => p.note)).toEqual(['With Sam'])
  })

  it('leaves plays newer than the last collection sync alone', async () => {
    // logged on another device after this one last heard from Discogs
    await db.plays.bulkAdd([play(1, day('2026-10-01')), play(1, day('2026-10-10'))])
    expect(await trimPlays([item(1, { 8: '1' })], ids, day('2026-10-05'))).toBe(0)
    expect(await db.plays.count()).toBe(2)
  })

  it('drops a noticed play before a logged one, whichever is newer', async () => {
    // this device noticed the count go up, then the play logged on another device arrived
    await db.plays.bulkAdd([
      play(1, day('2026-10-01')),
      { ...play(1, day('2026-10-10')), noticed: true, uid: 'seen:1:2' },
      play(1, day('2026-10-09')),
    ])
    expect(await trimPlays([item(1, { 8: '2' })], ids)).toBe(1)
    expect((await db.plays.toArray()).map((p) => [p.at, p.noticed])).toEqual([
      [day('2026-10-01'), undefined],
      [day('2026-10-09'), undefined],
    ])
  })

  it("leaves plays alone when there's no count to go by", async () => {
    await db.plays.bulkAdd([play(1, day('2026-10-01')), play(3, day('2026-10-02'))])
    expect(await trimPlays([item(1), item(3, { 8: 'lots' })], ids)).toBe(0)
    expect(await trimPlays([item(1, { 8: '5' })], { last: 9 })).toBe(0)
    expect(await db.plays.count()).toBe(2)
  })
})

describe('noticedPlays', () => {
  const since = day('2026-11-20') - 6 * 60 * 60 * 1000
  const now = day('2026-11-21') + 60 * 60 * 1000

  it('adds plays logged elsewhere, dated by Last Played', () => {
    const found = noticedPlays([item(1, { 8: '3', 9: '2026-11-02' })], [item(1, { 8: '5', 9: '2026-11-21' })], [], ids, since, now)
    expect(found.map((p) => [p.instanceId, p.releaseId, p.at, p.uid, p.noticed])).toEqual([
      [1, 10, day('2026-11-21') - 60_000, 'seen:1:4', true],
      [1, 10, day('2026-11-21'), 'seen:1:5', true],
    ])
    expect(found[0].scrobble).toBeUndefined()
  })

  it('counts from the plays already logged here when there are more of them', () => {
    // one logged here on another device and synced, which this device's copy doesn't show yet
    const logged = [play(1, day('2026-11-01')), play(1, day('2026-11-21'))]
    const found = noticedPlays([item(1, { 8: '1' })], [item(1, { 8: '3', 9: '2026-11-21' })], logged, ids, since, now)
    expect(found.map((p) => p.uid)).toEqual(['seen:1:3'])
  })

  it('makes the same play another device would, and only once', () => {
    const found = noticedPlays([item(1, { 8: '1' })], [item(1, { 8: '2', 9: '2026-11-21' })], [], ids, since, now)
    expect(found.map((p) => p.uid)).toEqual(['seen:1:2'])
    const synced = [play(1, day('2026-11-01')), { ...found[0] }]
    expect(noticedPlays([item(1, { 8: '1' })], [item(1, { 8: '2', 9: '2026-11-21' })], synced, ids, since, now)).toEqual([])
  })

  it('takes a play on the same day as the last one', () => {
    const found = noticedPlays([item(1, { 8: '1', 9: '2026-11-21' })], [item(1, { 8: '2', 9: '2026-11-21' })], [], ids, since, now)
    expect(found).toHaveLength(1)
  })

  it('leaves out imported history, new records, edits, and lowered counts', () => {
    const before = [item(1, { 8: '0' }), item(2, { 8: '1', 9: '2026-11-01' }), item(3, { 8: '4' }), item(4, { 8: '2' })]
    const after = [
      item(1, { 8: '1', 9: '2026-10-23' }), // an old date: imported, not played
      item(2, { 8: '2' }), // no date at all
      item(3, { 8: '40', 9: '2026-11-21' }), // too many at once to be listening
      item(4, { 8: '1', 9: '2026-11-21' }), // turned down
      item(5, { 8: '3', 9: '2026-11-21' }), // new to this device
    ]
    expect(noticedPlays(before, after, [], ids, since, now)).toEqual([])
  })

  it('needs a play count field, and uses the refresh time without a Last Played one', () => {
    expect(noticedPlays([item(1, { 9: '1' })], [item(1, { 9: '2' })], [], { last: 9 }, since, now)).toEqual([])
    const found = noticedPlays([item(1, { 8: '1' })], [item(1, { 8: '2' })], [], { count: 8 }, since, now)
    expect(found.map((p) => p.at)).toEqual([now])
  })
})

describe('listeningStats', () => {
  it('sorts most played, recent, forgotten, and never played', () => {
    const now = day('2026-10-14')
    const rows = [
      { item: item(1), count: 3, last: day('2026-10-01') },
      { item: item(2), count: 9, last: day('2024-05-01') },
      { item: item(3), count: 0 },
      { item: item(4), count: 1, last: day('2025-06-01') },
    ]
    const s = listeningStats(rows, now)
    expect(s.mostPlayed.map((r) => r.item.instanceId)).toEqual([2, 1, 4])
    expect(s.recent.map((r) => r.item.instanceId)).toEqual([1, 4, 2])
    expect(s.dusty.map((r) => r.item.instanceId)).toEqual([2, 4])
    expect(s.never.map((r) => r.item.instanceId)).toEqual([3])
  })
})

describe('listenbrainz', () => {
  it('parses track lengths', () => {
    expect(parseDuration('4:05')).toBe(245)
    expect(parseDuration('1:02:03')).toBe(3723)
    expect(parseDuration('')).toBeUndefined()
    expect(parseDuration(undefined)).toBeUndefined()
  })

  it('times listens so the last track ends when the play was logged', () => {
    const release = {
      id: 5,
      title: 'Album',
      artists: [{ name: 'Band (2)' }],
      tracklist: [
        { position: '', title: 'Side A', type_: 'heading' },
        { position: 'A1', title: 'One', duration: '3:00' },
        { position: 'A2', title: 'Two', duration: '', artists: [{ name: 'Guest' }] },
        { position: 'B1', title: 'Three', duration: '2:00' },
      ],
    } as unknown as Release
    const listens = listensFor(release, 1_000_000_000)
    expect(listens.map((l) => [l.track_metadata.track_name, l.track_metadata.artist_name, l.listened_at])).toEqual([
      ['One', 'Band', 1_000_000 - 120 - 210 - 180],
      ['Two', 'Guest', 1_000_000 - 120 - 210],
      ['Three', 'Band', 1_000_000 - 120],
    ])
    expect(listens[0].track_metadata.additional_info).toMatchObject({ tracknumber: 'A1', duration_ms: 180_000, discogs_release_id: 5 })
  })
})

describe('pickToPlay', () => {
  const now = day('2026-10-24')
  const row = (id: number, count: number, last?: string) => ({ item: item(id), count, last: last ? day(last) : undefined })
  const rows = [row(1, 9, '2026-10-24'), row(2, 3, '2025-06-01'), row(3, 0)]

  const tally = (shuffle: 'any' | 'rested') => {
    const seen = new Map<number, number>()
    let seed = 1
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let n = 0; n < 3000; n++) {
      const id = pickToPlay(rows, new Set(), shuffle, rand, now)!.item.instanceId
      seen.set(id, (seen.get(id) ?? 0) + 1)
    }
    return seen
  }

  it('gives every record the same chance, or leans toward ones that have waited', () => {
    for (const n of tally('any').values()) expect(Math.abs(n - 1000)).toBeLessThan(100)
    const seen = tally('rested')
    // played today < never played < not played in over a year
    expect(seen.get(1)!).toBeLessThan(seen.get(3)!)
    expect(seen.get(3)!).toBeLessThan(seen.get(2)!)
    expect(seen.get(1)!).toBeGreaterThan(0)
  })

  it("doesn't offer the same one twice until it runs out", () => {
    const offered = new Set([2, 3])
    expect(pickToPlay(rows, offered, 'any', () => 0.99, now)!.item.instanceId).toBe(1)
    expect(pickToPlay(rows, new Set([1, 2, 3]), 'any', () => 0, now)).toBeDefined()
    expect(pickToPlay([], new Set(), 'any', Math.random, now)).toBeUndefined()
  })
})
