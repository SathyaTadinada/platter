import { expect, it } from 'vitest'
import type { LibraryItem } from '../db/db'
import { ownMatches, searchesFor, yearOrRange } from './search'

const asked = (q: string) => JSON.parse(JSON.stringify(searchesFor(new URLSearchParams(q))))

it('asks Discogs for each field, and for a song on someone else’s record', () => {
  expect(asked('artist=Michael McDonald&title=Starting From Zero')).toEqual([
    { artist: 'Michael McDonald', q: 'Starting From Zero' },
    { track: 'Starting From Zero', credit: 'Michael McDonald' },
  ])
  expect(asked('q=blue')).toEqual([{ q: 'blue' }])
  expect(asked('credit=Mike Dean&country=usa&year=1970s')).toEqual([{ credit: 'Mike Dean', country: 'US', year: '1970-1979' }])
})

it('reads years however they’re written', () => {
  expect(['1975', '1970s', '1970 – 1979', '1970 to 1979'].map(yearOrRange)).toEqual(['1975', '1970-1979', '1970-1979', '1970-1979'])
})

it('finds your own records the same way, but leaves songs and credits to Discogs', () => {
  const items = [
    { releaseId: 1, artist: 'Lana Del Rey', title: 'Chemtrails Over The Country Club', label: 'Polydor', catno: '3549676' },
    { releaseId: 2, artist: 'Atalanta', title: 'Rey', label: 'EMI', catno: 'none' },
  ] as LibraryItem[]
  const own = (q: string) => ownMatches(new URLSearchParams(q), items).map((i) => i.releaseId)
  expect(own('q=lana del rey')).toEqual([1]) // not Atalanta
  expect(own('q=polydor chem')).toEqual([1])
  expect(own('artist=lana&title=country club')).toEqual([1])
  expect(own('artist=lana&title=polydor')).toEqual([])
  expect(own('catno=354-9676')).toEqual([1])
  expect(own('q=!!!')).toEqual([])
  expect(own('q=lana&credit=Mike Dean')).toEqual([])
})
