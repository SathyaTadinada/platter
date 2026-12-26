import { expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { recordsOf } from './household'

it('shows only the records of whoever is picked, even if they have none', () => {
  const mine = [{ instanceId: 1 }] as LibraryItem[]
  const sams = [{ instanceId: -1, owner: 'sam' }] as LibraryItem[]
  expect(recordsOf(mine, [], 'sam', 'me')).toEqual([])
  expect(recordsOf(mine, sams, 'sam', 'me')).toEqual(sams)
  expect(recordsOf(mine, sams, 'me', 'me')).toEqual(mine)
  expect(recordsOf(mine, sams, undefined, 'me')).toEqual([...mine, ...sams])
})
