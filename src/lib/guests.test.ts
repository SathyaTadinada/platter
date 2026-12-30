import { expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { forGuests } from './guests'

const item = (instanceId: number, more: Partial<LibraryItem> = {}) =>
  ({
    instanceId,
    releaseId: instanceId,
    title: `Record ${instanceId}`,
    artist: 'Someone',
    year: 1999,
    format: 'Vinyl, LP, Album',
    dateAdded: `2026-01-0${instanceId}T00:00:00-08:00`,
    rating: 5,
    fields: { 3: 'a private note' },
    ...more,
  }) as LibraryItem

it('gives guests one of each pressing, without housemates’ records or anything private', () => {
  const records = forGuests([item(1), item(2, { owner: 'sam' }), item(3, { originalYear: 1971 }), item(4, { releaseId: 1 })])
  expect(records).toEqual([
    { id: 4, title: 'Record 4', artist: 'Someone', year: 1999, format: 'Vinyl, LP' },
    { id: 3, title: 'Record 3', artist: 'Someone', year: 1971, format: 'Vinyl, LP' },
  ])
})
