// Builds src/demo/albums.json, for the demo's artist pages: the best known albums by everyone in the sample
// collection, with one cover link each. CC0 data otherwise.
// Usage: node --env-file=.env scripts/record-demo-albums.mjs
import { readFile, writeFile } from 'node:fs/promises'
import { get } from './discogs.mjs'

const MOST = 24
const sample = JSON.parse(await readFile(new URL('../tests/fixtures/collection-demo.json', import.meta.url), 'utf8'))
const own = new Set(sample.releases.map((r) => r.basic_information.master_id))
const catalog = JSON.parse(await readFile(new URL('../src/demo/catalog.json', import.meta.url), 'utf8'))
const artists = new Set(sample.releases.flatMap((r) => catalog.releases[r.id]?.artists.map((a) => a.name) ?? []))

const albums = {}
for (const artist of artists) {
  const { results } = await get(`/database/search?${new URLSearchParams({ type: 'master', artist, format: 'Album', per_page: '100' })}`)
  albums[artist] = results
    .filter((r) => r.title.startsWith(artist) && !r.format.some((f) => f === 'Unofficial Release' || f === 'Promo'))
    .sort((a, b) => own.has(b.id) - own.has(a.id) || b.community.have - a.community.have)
    .slice(0, MOST)
    .map(({ id, title, year, format, cover_image }) => ({ id, title, year, format: [...new Set(format)], cover_image }))
}

await writeFile(new URL('../src/demo/albums.json', import.meta.url), JSON.stringify(albums) + '\n')
console.log(`${artists.size} artists, ${Object.values(albums).flat().length} albums`)
