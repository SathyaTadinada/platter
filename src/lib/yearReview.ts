import type { LibraryItem } from '../db/db'
import { decadeOf, yearOf } from './library'
import type { Play } from './plays'
import type { ShareCard } from './shareCard'
import { wholePlays } from './sides'
import { secondsOf, stylusUse, type RecordLength } from './stylus'
import { byMonth, parseMoney, type MonthTotal } from './value'
import { plural } from './format'
import { dayAdded, localDate } from './time'

// A year of the collection: what came in, what got played, and for how long. Plays come from
// the log on this device; the Discogs fields only hold a total and the last date.

export type DayPlays = {
  plays: number
  seconds: number
  // in the order they were put on. No item: it's no longer in the collection. sides: when only some were played
  records: { id: number; item?: LibraryItem; plays: number; sides?: string[] }[]
}

export type YearReview = {
  year: number
  added: LibraryItem[] // oldest first
  addedByMonth: MonthTotal[]
  spent?: { total: number; count: number }
  plays: number
  played: number // different records
  hours: number
  estimated: boolean
  playsByMonth: MonthTotal[]
  playsByDay: Map<string, DayPlays> // by YYYY-MM-DD
  topRecords: { item: LibraryItem; count: number }[]
  topArtists: { name: string; count: number }[]
  genres: { name: string; count: number }[] // of the records added
  decade?: number // the decade most of the year's plays came from
  busiestDay?: number // 0 Sunday to 6 Saturday, when one day clearly leads (and there are enough plays to say)
  biggestBuy?: { item: LibraryItem; amount: number }
  oldest?: { item: LibraryItem; year: number } // of the records added, by the album's original year
}

const ENOUGH_FOR_A_DAY = 5

const TOP = 5

function ranked<K>(counts: Map<K, number>, top: number) {
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, top)
}

const bump = <K>(m: Map<K, number>, k: K, n = 1) => m.set(k, (m.get(k) ?? 0) + n)

// The top key, unless another ties it
function clearLeader<K>(counts: Map<K, number>): K | undefined {
  const [first, second] = ranked(counts, 2)
  return first && (!second || first[1] > second[1]) ? first[0] : undefined
}

export function yearReview(
  year: number,
  items: LibraryItem[],
  plays: Pick<Play, 'instanceId' | 'releaseId' | 'at' | 'sides' | 'seconds' | 'noticed'>[],
  lengths: Map<number, Pick<RecordLength, 'seconds' | 'estimated'>>,
  fields: { paid?: number; date?: number } = {},
  theirs: LibraryItem[] = [], // housemates' records, which only count when they're played
): YearReview {
  const y = String(year)
  const months = new Date(year, 11, 1)
  const added = items.filter((i) => dayAdded(i).startsWith(y)).sort((a, b) => a.dateAdded.localeCompare(b.dateAdded))

  let spent: YearReview['spent']
  let biggestBuy: YearReview['biggestBuy']
  if (fields.paid !== undefined) {
    spent = { total: 0, count: 0 }
    for (const i of items) {
      const amount = parseMoney(i.fields[fields.paid])
      const date = (fields.date !== undefined && i.fields[fields.date]) || dayAdded(i)
      if (amount === undefined || !date.startsWith(y)) continue
      spent.total += amount
      spent.count++
      if (amount > (biggestBuy?.amount ?? 0)) biggestBuy = { item: i, amount }
    }
  }

  let oldest: YearReview['oldest']
  for (const i of added) {
    const from = yearOf(i)
    if (from && from < (oldest?.year ?? Infinity)) oldest = { item: i, year: from }
  }

  const byId = new Map([...theirs, ...items].map((i) => [i.instanceId, i]))
  const thisYear = (p: Pick<Play, 'at'>) => localDate(p.at).startsWith(y)
  const inYear = wholePlays(plays).filter(thisYear)
  const logged = plays.filter(thisYear)
  const use = stylusUse(logged, lengths)
  const records = new Map<number, number>()
  const artists = new Map<string, number>()
  const decades = new Map<number, number>()
  const days = new Map<number, number>()
  for (const p of inYear) {
    bump(records, p.instanceId)
    bump(days, new Date(p.at).getDay())
    const item = byId.get(p.instanceId)
    if (!item) continue
    bump(artists, item.artist)
    const from = yearOf(item)
    if (from) bump(decades, decadeOf(from))
  }

  const genres = new Map<string, number>()
  for (const i of added) for (const g of i.genres) bump(genres, g)

  return {
    year,
    added,
    addedByMonth: byMonth(
      added.map((i) => ({ date: dayAdded(i), amount: 1 })),
      12,
      months,
    ),
    spent,
    plays: inYear.length,
    played: records.size,
    hours: use.hours,
    estimated: use.estimated,
    playsByMonth: byMonth(
      inYear.map((p) => ({ date: localDate(p.at), amount: 1 })),
      12,
      months,
    ),
    playsByDay: byDay(logged, new Set(inYear), lengths, byId),
    topRecords: ranked(records, Infinity)
      .flatMap(([id, count]) => (byId.has(id) ? [{ item: byId.get(id)!, count }] : []))
      .slice(0, TOP),
    topArtists: ranked(artists, TOP).map(([name, count]) => ({ name, count })),
    genres: ranked(genres, 3).map(([name, count]) => ({ name, count })),
    decade: ranked(decades, 1)[0]?.[0],
    busiestDay: inYear.length >= ENOUGH_FOR_A_DAY ? clearLeader(days) : undefined,
    biggestBuy,
    oldest,
  }
}

type Logged = Parameters<typeof yearReview>[2]

// whole: the plays that count as one, which leaves out the later sides of a record played in parts
function byDay(
  plays: Logged,
  whole: Set<Logged[number]>,
  lengths: Parameters<typeof yearReview>[3],
  items: Map<number, LibraryItem>,
): Map<string, DayPlays> {
  const days = new Map<string, DayPlays>()
  for (const p of [...plays].sort((a, b) => a.at - b.at)) {
    const day = localDate(p.at)
    const on = days.get(day) ?? { plays: 0, seconds: 0, records: [] }
    days.set(day, on)
    const n = whole.has(p) ? 1 : 0
    on.plays += n
    on.seconds += secondsOf(p, lengths)
    const r = on.records.find((r) => r.id === p.instanceId)
    if (!r) on.records.push({ id: p.instanceId, item: items.get(p.instanceId), plays: n, sides: p.sides && [...p.sides] })
    else {
      r.plays += n
      r.sides = r.sides && p.sides && [...new Set([...r.sides, ...p.sides])].sort()
    }
  }
  return days
}

// Four shades spread over the year's quietest to busiest days with plays, 0 being none, and how many
// plays each one in use stands for
export function dayShades(counts: number[]) {
  const some = counts.filter((n) => n > 0)
  const min = Math.min(...some)
  const max = Math.max(...some)
  const shade = (n: number) => (n <= 0 ? 0 : max === min ? 4 : 1 + Math.round(((n - min) / (max - min)) * 3))
  const key = [{ level: 0, from: 0, to: 0 }]
  for (let n = min; n <= max; n++) {
    const last = key.at(-1)!
    if (last.level === shade(n)) last.to = n
    else key.push({ level: shade(n), from: n, to: n })
  }
  return { shade, key }
}

// Years with anything to show, newest first
export function reviewYears(items: Pick<LibraryItem, 'dateAdded'>[], plays: Pick<Play, 'at'>[]): number[] {
  const years = new Set<number>()
  for (const i of items) years.add(Number(dayAdded(i).slice(0, 4)))
  for (const p of plays) years.add(new Date(p.at).getFullYear())
  return [...years].filter((n) => n > 1900).sort((a, b) => b - a)
}

// The year as a picture to share: plays as the big number, then what stood out
export function yearCard(user: string, r: YearReview, spent?: string, now = new Date()): ShareCard {
  const rows: ShareCard['rows'] = []
  if (r.hours >= 1) rows.push(['Listened for', plural(Math.round(r.hours), 'hour')])
  const top = r.topRecords[0]
  if (top) rows.push(['Most played', top.item.title, `${top.item.artist} · ${plural(top.count, 'play')}`])
  const artist = r.topArtists[0]
  if (artist && artist.name !== top?.item.artist) rows.push(['Top artist', artist.name, plural(artist.count, 'play')])
  if (r.added.length) rows.push(['Added', plural(r.added.length, 'record'), spent && `${spent} spent`])
  const played = r.plays > 0
  return {
    heading: `${user}’s ${r.year}${r.year === now.getFullYear() ? ' so far' : ''}`,
    count: played ? r.plays : r.added.length,
    unit: played ? (r.plays === 1 ? 'play' : 'plays') : r.added.length === 1 ? 'record added' : 'records added',
    rows,
  }
}
