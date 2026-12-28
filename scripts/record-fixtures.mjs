// Records real API responses into tests/fixtures. Needs DISCOGS_TOKEN in .env.
// Usage: node --env-file=.env scripts/record-fixtures.mjs
import { writeFile } from 'node:fs/promises'
import { get, USER_AGENT } from './discogs.mjs'

const out = new URL('../tests/fixtures/', import.meta.url)

const identity = await get('/oauth/identity')
const me = identity.username

// swap the real account for a fake one so personal details don't land in git
function scrub(data) {
  return JSON.parse(JSON.stringify(data).replaceAll(me, 'platter-test').replaceAll(String(identity.id), '1'))
}

async function save(name, data) {
  await writeFile(new URL(name + '.json', out), JSON.stringify(scrub(data), null, 2) + '\n')
  console.log('saved', name)
}

const u = `/users/${me}`

await save('identity', identity)
const search = await get('/database/search?barcode=075678164125&type=release&per_page=5')
await save('search-barcode', search)
// Discogs barcode search is fuzzy: a made-up code still returns unrelated releases
await save('search-fuzzy', await get('/database/search?barcode=000000000017&type=release&per_page=5'))
await save('release-cd', await get('/releases/10176645'))
await save('release-vinyl', await get('/releases/249504'))
await save('fields', await get(`${u}/collection/fields`))

// real page shape, but the items are rebuilt from public releases so the
// actual collection never ends up in the repo
const coll = await get(`${u}/collection/folders/0/releases?per_page=1`)
const template = coll.releases[0]
const picks = [
  { id: 249504, master_id: 96559, title: 'Never Gonna Give You Up', artist: 'Rick Astley' },
  { id: 1934367, master_id: 59501, title: 'Hotel California', artist: 'Eagles' },
  { id: 367084, master_id: 23934, title: 'Kind Of Blue', artist: 'Miles Davis' },
]
coll.releases = picks.map((p, i) => ({
  ...template,
  id: p.id,
  instance_id: 1000 + i,
  folder_id: 1,
  date_added: '2026-01-01T00:00:00-08:00',
  notes: [{ field_id: 1, value: 'Near Mint (NM or M-)' }],
  basic_information: {
    ...template.basic_information,
    id: p.id,
    master_id: p.master_id,
    title: p.title,
    artists: [{ ...template.basic_information.artists[0], name: p.artist }],
    resource_url: `https://api.discogs.com/releases/${p.id}`,
  },
}))
coll.pagination = { page: 1, pages: 1, per_page: 100, items: 3, urls: {} }
await save('collection-page', coll)
await save('wants', await get(`${u}/wants?per_page=100`))
await save('marketplace-stats', await get('/marketplace/stats/10176645'))

const mb = await fetch('https://musicbrainz.org/ws/2/release?query=barcode:075678164125&fmt=json&limit=3', {
  headers: { 'User-Agent': USER_AGENT },
})
if (!mb.ok) throw new Error(`${mb.status} from MusicBrainz`)
await save('musicbrainz-barcode', await mb.json())
