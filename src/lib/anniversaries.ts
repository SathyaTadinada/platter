import type { LibraryItem } from '../db/db'

// Albums that came out a round number of years ago, going by the original release date

const EVERY = 5 // years
const DAY = 24 * 60 * 60 * 1000

type Dated = Pick<LibraryItem, 'originalDate'>
const partsOf = (i: Dated) => (i.originalDate ?? '').split('-').map(Number)
const round = (years: number) => years > 0 && years % EVERY === 0

// How old an album turns within three days of now, when it's a round number and the day is known
export function turning(item: Dated, now = Date.now()): number | undefined {
  const [y, m, d] = partsOf(item)
  if (!y || !m || !d) return undefined
  const year = new Date(now).getFullYear()
  // the years either side too, for the days around New Year
  return [year - 1, year, year + 1]
    .filter((then) => round(then - y) && Math.abs(new Date(then, m - 1, d, 12).getTime() - now) <= 3.5 * DAY)
    .map((then) => then - y)[0]
}

// The ones this month, in order, with each album once
export function anniversaries<I extends LibraryItem>(items: I[], now = new Date()): { item: I; years: number }[] {
  const seen = new Set<number>()
  return items
    .flatMap((item) => {
      const [y, m] = partsOf(item)
      const years = now.getFullYear() - y
      if (m !== now.getMonth() + 1 || !round(years) || (item.masterId && seen.has(item.masterId))) return []
      seen.add(item.masterId)
      return [{ item, years }]
    })
    .sort((a, b) => (partsOf(a.item)[2] ?? 32) - (partsOf(b.item)[2] ?? 32))
}
