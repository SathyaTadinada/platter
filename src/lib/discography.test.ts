import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../api/discogs/types'
import type { LibraryItem } from '../db/db'
import { albumsBy, isBy } from './discography'

const album = (id: number, title: string, year?: string, ...format: string[]) =>
  ({ id, type: 'master', title, year, format: ['Vinyl', 'LP', 'Album', ...format], uri: `/master/${id}` }) as SearchResult

describe('isBy', () => {
  it('takes the whole name, alone or with others', () => {
    for (const a of [
      'Prince',
      'Prince & The Revolution',
      'Sheila E. And Prince',
      'Prince = プリンス*',
      'Sheila E., Prince',
      'The Prince Quintet',
    ])
      expect(isBy('Prince', a)).toBe(true)
    for (const a of ['Prince Royce', 'Prince (2)', 'The Prince', 'Princess', 'Prince Royce*']) expect(isBy('Prince', a)).toBe(false)
    expect(isBy('Nirvana (2)', 'Nirvana (2)')).toBe(true)
    expect(isBy('Nirvana (2)', 'Nirvana')).toBe(false)
    expect(isBy('Simon & Garfunkel', 'Simon & Garfunkel')).toBe(true)
    expect(isBy('AC/DC', 'AC/DC')).toBe(true)
  })

  it('knows other spellings of the name', () => {
    expect(isBy('Brian Eno', 'Eno*')).toBe(true)
    expect(isBy('Kanye West', 'kanYeWest*')).toBe(true)
    expect(isBy('Cannonball Adderley', 'Julian "Cannonball" Adderley*')).toBe(true)
    expect(isBy('Ye', 'Yena*')).toBe(false)
  })
})

describe('albumsBy', () => {
  it('goes oldest first, marks yours, and leaves out bootlegs you don’t own', () => {
    const own = { instanceId: 7, releaseId: 70, masterId: 4 } as LibraryItem
    const found = albumsBy(
      'Low',
      [
        album(1, 'Low - Third', '2002'),
        album(2, 'Low - Undated'),
        album(3, 'Low - Bootleg', '1995', 'Unofficial Release'),
        album(4, 'Low - Taped', '1999', 'Unofficial Release'),
        album(5, 'Low Roar - Other', '2011'),
        album(6, 'Low - Best', '2001', 'Compilation'),
      ],
      [own],
      [{ releaseId: 1, masterId: 1 }],
    )
    expect(found.map((a) => a.title)).toEqual(['Taped', 'Best', 'Third', 'Undated'])
    expect(found.map((a) => [Boolean(a.own), a.wanted, a.compilation])).toEqual([
      [true, false, false],
      [false, false, true],
      [false, true, false],
      [false, false, false],
    ])
  })
})
