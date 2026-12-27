import { beforeEach, expect, it } from 'vitest'
import type { Release } from '../api/discogs/types'
import { db } from '../db/db'
import { contentsOf, findInside, findNamed, rememberContents, staleContents } from './contents'

const release = {
  id: 7,
  title: 'The Album',
  uri: '',
  country: 'US',
  artists: [{ name: 'Various' }],
  labels: [{ name: 'Cactus Jack', catno: 'X 1' }],
  formats: [],
  identifiers: [{ type: 'Matrix / Runout', value: 'STL-546 1H' }],
  extraartists: [
    { name: 'Mike Dean (2)', role: 'Producer' },
    { name: 'Mike Dean (2)', role: 'Mixed By' },
  ],
  companies: [{ name: 'Sterling Sound', entity_type_name: 'Mastered At' }],
  tracklist: [
    { position: 'A', title: 'Side One', duration: '', type_: 'heading' },
    {
      position: 'A1',
      title: 'Starting From Zero',
      duration: '3:00',
      artists: [{ name: 'Justice (3)', join: 'Feat.' }, { name: 'Michael McDonald' }],
    },
    { position: 'A2', title: 'Café', duration: '2:00', extraartists: [{ name: 'Joanna Newsom', role: 'Harp' }] },
  ],
} as Release

const find = (q: string) => findInside(contentsOf(release), q, 'The Album Various')

it('finds a record by what’s on it, and says what matched', () => {
  expect(find('michael mcdonald')).toBe('Starting From Zero · Justice Feat. Michael McDonald')
  expect(find('starting from zero')).toBe('Starting From Zero')
  expect(find('cafe')).toBe('Café')
  expect(find('mastered at sterling sound')).toBe('Sterling Sound · Mastered At')
  expect(find('produced and mixed by mike dean')).toBe('Mike Dean · Producer, Mixed By')
  expect(find('stl5461h')).toBe('STL5461H')
})

it('takes the words from one song or person, with the record’s own title and artist', () => {
  expect(find('the album harp')).toBe('Café · Joanna Newsom')
  expect(find('michael harp')).toBeUndefined()
  expect(find('album sterling')).toBe('Sterling Sound · Mastered At')
  expect(find('album ster')).toBeUndefined()
  expect(find('ann')).toBeUndefined() // not Joanna
  expect(find('various')).toBeUndefined() // the record itself matches that
})

it('finds someone from a link by their whole name', () => {
  const c = contentsOf(release)
  expect(findNamed(c, 'Michael McDonald')).toBe('Starting From Zero · Justice Feat. Michael McDonald')
  expect(findNamed(c, 'Mike Dean')).toBe('Mike Dean · Producer, Mixed By')
  expect(findNamed(c, 'Mike')).toBeUndefined()
})

it('keeps what someone did short, unless a detail was searched for', () => {
  const roles = ['Producer [Executive]', 'Producer', 'Drums', 'Bass', 'Edited By [Vocal Editing]']
  const c = contentsOf({ ...release, extraartists: roles.map((role) => ({ name: 'Ana', role })) })
  expect(findInside(c, 'ana', '')).toBe('Ana · Producer, Drums and 2 more')
  expect(findInside(c, 'vocal editing', '')).toBe('Ana · Edited By [Vocal Editing]')
})

beforeEach(async () => {
  await Promise.all([db.contents.clear(), db.collection.clear(), db.housemates.clear()])
})

it('looks each release up once, a housemate’s too', async () => {
  await db.collection.bulkPut([
    { instanceId: 1, releaseId: 7 },
    { instanceId: 2, releaseId: 7 },
    { instanceId: 3, releaseId: 8 },
  ] as never)
  await db.table('housemates').put({ instanceId: -1, releaseId: 9, person: 'x', owner: 'x', key: 'x' })
  expect((await staleContents()).map((c) => c.id)).toEqual([7, 8, 9])
  await rememberContents(release)
  expect((await staleContents()).map((c) => c.id)).toEqual([8, 9])
  expect(await staleContents(Date.now() + 200 * 86_400_000)).toContainEqual({ id: 7, upkeep: true })
})
