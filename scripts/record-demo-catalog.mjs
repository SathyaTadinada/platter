// Builds src/demo/catalog.json, since Discogs won't answer the demo. CC0 data only, plus each release's
// main image link. Has the sample collection, its wantlist record, other pressings of a few albums,
// and some albums to find and add.
// Usage: node --env-file=.env scripts/record-demo-catalog.mjs
import { readFile, writeFile } from 'node:fs/promises'

const token = process.env.DISCOGS_TOKEN
if (!token) throw new Error('DISCOGS_TOKEN missing')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function get(path) {
  for (;;) {
    const res = await fetch(`https://api.discogs.com${path}`, {
      headers: { 'User-Agent': 'Platter/0.1 +https://platter.tadinada.com', Authorization: `Discogs token=${token}` },
    })
    await sleep(1100)
    if (res.status === 429) {
      await sleep(60_000)
      continue
    }
    if (!res.ok) throw new Error(`${res.status} ${path}`)
    return res.json()
  }
}

const sample = JSON.parse(await readFile(new URL('../tests/fixtures/collection-demo.json', import.meta.url), 'utf8'))
const owned = sample.releases.map((r) => r.id)
const WANTED = 10176645 // the sample wantlist's record

const others = [
  ['Kate Bush', 'Hounds Of Love'],
  ['John Coltrane', 'Blue Train'],
  ['U2', 'The Joshua Tree'],
  ['Steely Dan', 'Aja'],
  ['Paul Simon', 'Graceland'],
  ['Bruce Springsteen', 'Born To Run'],
  ['Eagles', 'Hotel California'],
  ['Radiohead', 'Kid A'],
  ['Daft Punk', 'Random Access Memories'],
  ['Frank Ocean', 'Channel Orange'],
  ['Kanye West', 'The College Dropout'],
  ['The Beatles', "Sgt. Pepper's Lonely Hearts Club Band"],
]

const ids = new Set([...owned, WANTED])
for (const [artist, title] of others) {
  const q = new URLSearchParams({ artist, release_title: title, type: 'release', format: 'Vinyl', per_page: '5' })
  const hit = (await get(`/database/search?${q}`)).results.find((r) => r.cover_image && !r.cover_image.endsWith('spacer.gif'))
  if (hit) ids.add(hit.id)
}

// two more vinyl pressings of a few albums, so a search finds several and runouts can be matched
const repressed = sample.releases
  .slice(0, 6)
  .map((r) => r.basic_information.master_id)
  .filter(Boolean)
for (const master of repressed) {
  const { versions } = await get(`/masters/${master}/versions?format=Vinyl&per_page=10`)
  for (const v of versions.filter((v) => !ids.has(v.id)).slice(0, 2)) ids.add(v.id)
}

const credits = (list) => (list?.length ? list.map(({ name, anv, role }) => ({ name, anv: anv || undefined, role })) : undefined)

const keep = (r) => {
  const image = r.images?.find((i) => i.type === 'primary') ?? r.images?.[0]
  return {
    id: r.id,
    title: r.title,
    year: r.year,
    country: r.country,
    released: r.released,
    master_id: r.master_id,
    uri: r.uri,
    genres: r.genres,
    styles: r.styles,
    artists: r.artists?.map(({ name, anv, join }) => ({ name, anv, join })),
    labels: r.labels?.map(({ name, catno }) => ({ name, catno })),
    formats: r.formats?.map(({ name, qty, descriptions, text }) => ({ name, qty, descriptions, text })),
    identifiers: r.identifiers?.map(({ type, value, description }) => ({ type, value, description })),
    extraartists: credits(r.extraartists),
    companies: r.companies?.map(({ name, entity_type_name }) => ({ name, entity_type_name })),
    series: r.series?.length ? r.series.map(({ name }) => ({ name })) : undefined,
    tracklist: r.tracklist?.map(({ position, title, duration, type_, artists, extraartists }) => ({
      position,
      title,
      duration,
      type_,
      artists: artists?.map(({ name, anv, join }) => ({ name, anv, join })),
      extraartists: credits(extraartists),
    })),
    images: image ? [{ type: image.type, uri: image.uri, uri150: image.uri150, width: image.width, height: image.height }] : undefined,
    thumb: r.thumb,
  }
}

const releases = {}
for (const id of ids) releases[id] = keep(await get(`/releases/${id}`))

// album years and dates: each master's year, and the date of its main release
const masters = {}
const dates = {}
for (const master of new Set(
  Object.values(releases)
    .map((r) => r.master_id)
    .filter(Boolean),
)) {
  const m = await get(`/masters/${master}`)
  masters[master] = { id: m.id, year: m.year, main_release: m.main_release }
  if (m.main_release && !releases[m.main_release]) dates[m.main_release] = (await get(`/releases/${m.main_release}`)).released
}

await writeFile(new URL('../src/demo/catalog.json', import.meta.url), JSON.stringify({ releases, masters, dates }) + '\n')
console.log(`${Object.keys(releases).length} releases, ${Object.keys(masters).length} masters`)
