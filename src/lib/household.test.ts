import type { Housemate } from './cloudApi'
import { expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { hasCompany, NOBODY, recordsOf, whoHas } from './household'
import { facets, filterItems, oneOfEach, type LibraryQuery } from './library'

it('shows only the records of whoever is picked, even if they have none', () => {
  const mine = [{ instanceId: 1 }] as LibraryItem[]
  const sams = [{ instanceId: -1, owner: 'sam' }] as LibraryItem[]
  expect(recordsOf(mine, [], 'sam', 'me')).toEqual([])
  expect(recordsOf(mine, sams, 'sam', 'me')).toEqual(sams)
  expect(recordsOf(mine, sams, 'me', 'me')).toEqual(mine)
  expect(recordsOf(mine, sams, undefined, 'me')).toEqual([...mine, ...sams])
})

it('shows a record several people have once, yours first, and counts it once', () => {
  const copy = (instanceId: number, releaseId: number, owner?: string, note = '') =>
    ({
      instanceId,
      releaseId,
      owner,
      title: `R${releaseId}`,
      artist: '',
      year: 1970,
      format: '',
      formatNames: ['Vinyl'],
      formatTags: [],
      genres: ['Jazz'],
      styles: [],
      rating: 0,
      folderId: 1,
      fields: { 1: note },
    }) as unknown as LibraryItem
  // 4 has two of yours, sam's, and alex's; 5 has sam's and alex's
  const all = [
    copy(1, 3),
    copy(2, 4),
    copy(3, 4),
    copy(11, 4, 'sam', 'signed'),
    copy(12, 5, 'sam'),
    copy(21, 4, 'alex'),
    copy(22, 5, 'alex'),
  ]
  const { shown, copies } = oneOfEach(all)
  expect(shown.map((i) => i.instanceId)).toEqual([1, 2, 3, 12])
  expect([...copies].map(([id, list]) => [id, list.map((i) => i.instanceId)])).toEqual([
    [2, [11, 21]],
    [12, [22]],
  ])
  const q = { q: '', sort: 'added', reversed: false, filters: { fields: {} } } as LibraryQuery
  expect(facets(all, q, [], []).genre).toEqual([expect.objectContaining({ value: 'Jazz', count: 4 })])
  // what only theirs says still finds it
  expect(oneOfEach(filterItems(all, { ...q, q: 'signed' })).shown.map((i) => i.instanceId)).toEqual([11])
  expect(whoHas(true, ['sam', 'alex'])).toEqual({ yours: true, names: 'You, sam, and alex', short: '3' })
  expect(whoHas(false, ['sam', 'alex'])).toMatchObject({ short: 'sam +1' })
  expect(whoHas(true, [])).toBeUndefined()
})

it('sends records once someone is invited, without waiting for them to join', () => {
  const me = { username: 'me', you: true } as Housemate
  expect(hasCompany({ ...NOBODY, members: [me] })).toBe(false)
  expect(hasCompany({ ...NOBODY, members: [me], sent: [{ username: 'sam', since: 1 }] })).toBe(true)
})
