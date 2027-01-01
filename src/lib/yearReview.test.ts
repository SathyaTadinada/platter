import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { dayShades, reviewYears, yearCard, yearReview } from './yearReview'

const item = (instanceId: number, dateAdded: string, more: Partial<LibraryItem> = {}) =>
  ({
    instanceId,
    releaseId: instanceId,
    title: String(instanceId),
    artist: 'A',
    year: 0,
    genres: [],
    fields: {},
    dateAdded,
    ...more,
  }) as LibraryItem
const play = (instanceId: number, day: string) => ({ instanceId, releaseId: instanceId, at: Date.parse(`${day}T20:00`) })

const items = [
  item(1, '2025-12-30T10:00:00-08:00', { artist: 'Bowie', year: 2016, originalYear: 1972, genres: ['Rock'], fields: { 5: '$20' } }),
  item(2, '2026-02-01T10:00:00-08:00', { artist: 'Bowie', year: 1977, genres: ['Rock'], fields: { 5: '$30', 7: '2025-11-02' } }),
  item(3, '2026-03-15T10:00:00-08:00', { artist: 'Sade', year: 1984, genres: ['Funk / Soul', 'Pop'], fields: { 5: '$15' } }),
]
const plays = [
  play(1, '2026-01-02'),
  play(1, '2026-03-01'),
  play(2, '2026-03-02'),
  play(3, '2026-05-05'),
  play(3, '2025-06-01'),
  play(9, '2026-04-01'),
]
const lengths = new Map([
  [1, { seconds: 3600, estimated: false }],
  [2, { seconds: 1800, estimated: false }],
  [3, { seconds: 2400, estimated: false }],
])

describe('yearReview', () => {
  it('goes by the day where you are, not where Discogs is', () => {
    // half past midnight on New Year here, still the year before in Discogs' time
    const at = new Date(2026, 0, 1, 0, 30).getTime()
    const late = item(4, new Date(at - 12 * 3600_000).toISOString().replace('Z', '-12:00'))
    expect(late.dateAdded).toContain('2025-12-31')
    expect(reviewYears([late], [])).toEqual([2026])
    expect(yearReview(2026, [late], [], new Map()).addedByMonth[0].total).toBe(1)
  })

  const r = yearReview(2026, items, plays, lengths, { paid: 5, date: 7 })

  it('lists what came in that year', () => {
    expect(r.added.map((i) => i.instanceId)).toEqual([2, 3])
    expect(r.addedByMonth.map((m) => m.total)).toEqual([0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(r.genres).toEqual([
      { name: 'Rock', count: 1 },
      { name: 'Funk / Soul', count: 1 },
      { name: 'Pop', count: 1 },
    ])
  })

  it('adds up spending by purchase date when there is one', () => {
    expect(r.spent).toEqual({ total: 15, count: 1 })
    expect(yearReview(2025, items, plays, lengths, { paid: 5, date: 7 }).spent).toEqual({ total: 50, count: 2 })
    expect(yearReview(2026, items, plays, lengths).spent).toBeUndefined()
  })

  it('counts the year’s plays and hours', () => {
    expect(r).toMatchObject({ plays: 5, played: 4, estimated: true })
    // three known records, plus a removed one guessed at 40 minutes
    expect(r.hours).toBeCloseTo((3600 * 2 + 1800 + 2400 + 2400) / 3600)
    expect(r.playsByMonth.slice(0, 5).map((m) => m.total)).toEqual([1, 0, 2, 1, 1])
  })

  it('ranks records, artists, and the decade, skipping records no longer in the collection', () => {
    expect(r.topRecords.map((t) => [t.item.instanceId, t.count])).toEqual([
      [1, 2],
      [2, 1],
      [3, 1],
    ])
    expect(r.topArtists).toEqual([
      { name: 'Bowie', count: 3 },
      { name: 'Sade', count: 1 },
    ])
    expect(r.decade).toBe(1970)
  })
})

describe('highlights', () => {
  it('finds the biggest buy and the oldest album added', () => {
    const r = yearReview(2026, items, plays, lengths, { paid: 5, date: 7 })
    expect(r.biggestBuy).toMatchObject({ item: { instanceId: 3 }, amount: 15 })
    expect(yearReview(2025, items, plays, lengths, { paid: 5, date: 7 }).biggestBuy).toMatchObject({ item: { instanceId: 2 }, amount: 30 })
    expect(r.oldest).toMatchObject({ item: { instanceId: 2 }, year: 1977 })
  })

  it('names the busiest day only when one leads and there are enough plays', () => {
    // five plays on five different days: no leader
    expect(yearReview(2026, items, plays, lengths).busiestDay).toBeUndefined()
    // two more on Sundays (March 1 2026 is one)
    const more = [...plays, play(2, '2026-03-08'), play(3, '2026-03-15')]
    expect(yearReview(2026, items, more, lengths).busiestDay).toBe(0)
    expect(yearReview(2026, items, more.slice(0, 2), lengths).busiestDay).toBeUndefined()
  })
})

describe('reviewYears', () => {
  it('lists years with records added or played, newest first', () => {
    expect(reviewYears(items, plays)).toEqual([2026, 2025])
  })
})

describe('yearCard', () => {
  it('leads with plays and lists what stood out', () => {
    const r = yearReview(2026, items, plays, lengths)
    const card = yearCard('sam', r, '$45', new Date('2026-10-24T12:00'))
    expect(card).toMatchObject({ heading: 'sam’s 2026 so far', count: 5, unit: 'plays' })
    expect(card.rows).toEqual([
      ['Listened for', '4 hours'],
      ['Most played', '1', 'Bowie · 2 plays'],
      ['Added', '2 records', '$45 spent'],
    ])
  })

  it('leads with records added in a year with no plays', () => {
    const card = yearCard('sam', yearReview(2025, items, [], lengths), undefined, new Date('2026-10-24T12:00'))
    expect(card).toMatchObject({ heading: 'sam’s 2025', count: 1, unit: 'record added' })
  })
})

describe('plays by day', () => {
  it('has each day’s plays, hours, and records, with sides logged one at a time as one play', () => {
    const side = (id: number, at: string, s: string) => ({ instanceId: id, releaseId: id, at: Date.parse(at), sides: [s], seconds: 600 })
    const log = [side(2, '2026-03-02T23:50', 'A'), side(2, '2026-03-03T00:20', 'B'), play(1, '2026-03-02'), play(9, '2026-03-02')]
    const days = yearReview(2026, items, log, lengths).playsByDay
    expect(days.get('2026-03-02')).toMatchObject({
      plays: 3,
      seconds: 3600 + 2400 + 600,
      records: [
        { id: 1, item: { instanceId: 1 }, plays: 1 },
        { id: 9, item: undefined, plays: 1 },
        { id: 2, plays: 1, sides: ['A'] },
      ],
    })
    // the other side, after midnight
    expect(days.get('2026-03-03')).toMatchObject({ plays: 0, seconds: 600, records: [{ id: 2, plays: 0, sides: ['B'] }] })
  })

  it('shades from the quietest day to the busiest', () => {
    const shades = (counts: number[]) => dayShades(counts).key.map((k) => [k.level, k.from, k.to])
    expect(shades([1, 2, 3, 4])).toEqual([0, 1, 2, 3, 4].map((n) => [n, n, n]))
    expect(shades([1, 0, 10])).toEqual([
      [0, 0, 0],
      [1, 1, 2],
      [2, 3, 5],
      [3, 6, 8],
      [4, 9, 10],
    ])
    expect(shades([2, 2])).toEqual([
      [0, 0, 0],
      [4, 2, 2],
    ])
    expect(shades([])).toEqual([[0, 0, 0]])
  })
})
