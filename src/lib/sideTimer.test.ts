import { expect, it } from 'vitest'
import {
  correctSide,
  parseSide,
  pauseSide,
  playSide,
  resumeSide,
  sideNow,
  sideStatus,
  startSides,
  stopSideOf,
  timedSides,
} from './sideTimer'

const track = (position: string, duration?: string) => ({ position, title: '', duration, type_: 'track' })
const lp = [track('A1', '10:00'), track('A2', '8:00'), track('B1', '20:00')]
const MIN = 60_000

it('times each side, then the next once it’s turned over', () => {
  startSides('p1', timedSides(lp), 0)
  const a = parseSide(sideNow())!
  expect(sideStatus(a, 4 * MIN)).toEqual({ side: 'A', left: 14 * 60, next: 'B' })
  expect(sideStatus(a, 19 * MIN)).toEqual({ side: 'A', left: 0, next: 'B' })
  expect(sideStatus(a, 60 * MIN)).toBeUndefined()
  playSide(a, 1, 20 * MIN)
  expect(sideStatus(parseSide(sideNow())!, 30 * MIN)).toEqual({ side: 'B', left: 10 * 60, next: undefined })
  stopSideOf('p2')
  expect(sideNow()).not.toBeNull()
  stopSideOf('p1')
  expect(sideNow()).toBeNull()
})

it('can be paused, and corrected', () => {
  startSides('p1', timedSides(lp), 0)
  const now = () => parseSide(sideNow())!
  pauseSide(now(), 5 * MIN)
  expect(sideStatus(now(), 50 * MIN)?.left).toBe(13 * 60)
  correctSide(now(), -60, 50 * MIN)
  expect(sideStatus(now(), 50 * MIN)?.left).toBe(12 * 60)
  resumeSide(now(), 50 * MIN)
  expect(sideStatus(now(), 52 * MIN)?.left).toBe(10 * 60)
  // never more than the whole side
  correctSide(now(), 60 * 60, 52 * MIN)
  expect(sideStatus(now(), 52 * MIN)?.left).toBe(18 * 60)
})

it('only times sides with every length known', () => {
  expect(timedSides(lp, ['B'])).toEqual([{ side: 'B', seconds: 1200 }])
  expect(timedSides([...lp, track('B2')])).toEqual([])
  expect(timedSides([track('1', '3:00')])).toEqual([])
})
