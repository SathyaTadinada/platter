import { expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { anniversaries, turning } from './anniversaries'

const item = (masterId: number, originalDate?: string) => ({ masterId, originalDate }) as LibraryItem
const at = (s: string) => new Date(`${s}T09:00`)

it('finds albums turning a round number this week, New Year included', () => {
  expect(turning(item(1, '1976-12-30'), at('2026-12-28').getTime())).toBe(50)
  expect(turning(item(1, '1977-01-01'), at('2026-12-30').getTime())).toBe(50)
  expect(turning(item(1, '1976-12-20'), at('2026-12-28').getTime())).toBeUndefined()
  expect(turning(item(1, '1977-12-28'), at('2026-12-28').getTime())).toBeUndefined()
  expect(turning(item(1, '1976-12'), at('2026-12-28').getTime())).toBeUndefined()
})

it('lists this month’s by day, each album once and undated ones last', () => {
  const list = [item(1, '1976-12'), item(2, '1991-12-20'), item(3, '2016-12-02'), item(2, '1991-12-20'), item(4, '1976-11-02'), item(5)]
  expect(anniversaries(list, at('2026-12-28')).map((a) => [a.item.masterId, a.years])).toEqual([
    [3, 10],
    [2, 35],
    [1, 50],
  ])
})
