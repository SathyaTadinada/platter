import { expect, it } from 'vitest'
import { searchesFor, yearOrRange } from './search'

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
