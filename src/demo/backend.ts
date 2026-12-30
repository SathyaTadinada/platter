// The demo account. "Your" collection is a sample kept in this browser, and catalog lookups
// (search, releases, prices) come from the demo's own catalog.
import demo from '../../tests/fixtures/collection-demo.json'
import { catalogMaster, catalogRelease, catalogReleaseOrDate, demoPrice, demoStats, searchAlbums, searchCatalog } from './catalog'
import type { CollectionField, CollectionItem, Release, WantItem } from '../api/discogs/types'
import { getSetting, setSetting } from '../db/db'
import { formatLoan } from '../lib/loans'
import { localDate } from '../lib/time'

export const DEMO_USER = 'demo'
const API = 'https://api.discogs.com'
const STATE_KEY = 'demo.state'

type Folder = { id: number; name: string }
type State = { folders: Folder[]; items: CollectionItem[]; wants: WantItem[]; nextId: number }

const GRADES = [
  'Mint (M)',
  'Near Mint (NM or M-)',
  'Very Good Plus (VG+)',
  'Very Good (VG)',
  'Good Plus (G+)',
  'Good (G)',
  'Fair (F)',
  'Poor (P)',
]
const text = (id: number, name: string, position: number): CollectionField => ({
  id,
  name,
  type: 'textarea',
  position,
  public: false,
  lines: id === 3 ? 3 : 1,
})

// ordered like a real account's (yours sets the order on Discogs; Notes is a Discogs default
// that tends to end up last); the ids match the sample collection's notes
export const DEMO_FIELDS: CollectionField[] = [
  { id: 1, name: 'Media Condition', type: 'dropdown', position: 1, public: false, options: GRADES },
  { id: 2, name: 'Sleeve Condition', type: 'dropdown', position: 2, public: false, options: ['Generic', 'No Cover', ...GRADES] },
  text(5, 'Purchase Price', 3),
  text(6, 'Purchased From', 4),
  text(7, 'Purchase Date', 5),
  text(4, 'Location', 6),
  text(8, 'Play Count', 7),
  text(9, 'Last Played', 8),
  text(3, 'Notes', 9),
  text(10, 'Lent To', 10),
]

const DAY = 24 * 60 * 60 * 1000

function initialState(now = Date.now()): State {
  const items = structuredClone((demo as unknown as { releases: CollectionItem[] }).releases)
  // the sample's dates are fixed; move them so the newest record went in two weeks ago, gaps
  // kept, or the month charts and "added this year" would empty out as time goes by
  const shift = now - 14 * DAY - Math.max(...items.map((i) => Date.parse(i.date_added)))
  const moved = (date: string) => new Date(Date.parse(date) + shift).toISOString()
  for (const item of items) item.date_added = moved(item.date_added)
  // one record out on loan, so lending can be seen without setting anything up
  const lent = items.find((i) => i.basic_information.title === 'Rumours')
  if (lent) lent.notes = [...(lent.notes ?? []), { field_id: 10, value: formatLoan('Sam', now - 18 * DAY) }]
  // purchase prices on two out of three records, so "paid vs now" has something to compare
  items.forEach((item, n) => {
    if (n % 3 === 2 || item.notes?.some((x) => x.field_id === 5)) return
    item.notes = [...(item.notes ?? []), { field_id: 5, value: usd(12 + ((item.id * 31) % 2400) / 100) }]
  })
  // and a listening history, matching what enterDemo puts in the local play log
  const plays = demoPlays(items)
  for (const item of items) {
    const mine = plays.filter((p) => p.instanceId === item.instance_id)
    if (!mine.length) continue
    const day = localDate(Math.max(...mine.map((p) => p.at)))
    item.notes = [...(item.notes ?? []), { field_id: 8, value: String(mine.length) }, { field_id: 9, value: day }]
  }
  return {
    folders: [
      { id: 1, name: 'Uncategorized' },
      { id: 2, name: 'Shelf' },
    ],
    items,
    // one wantlist entry, so wantlist matches can be tried (Genesis, Invisible Touch)
    wants: [
      {
        id: 10176645,
        date_added: moved('2026-09-20T18:00:00-07:00'),
        basic_information: {
          id: 10176645,
          master_id: 29002,
          title: 'Invisible Touch',
          year: 1986,
          artists: [{ name: 'Genesis' }],
          labels: [],
          formats: [{ name: 'CD', qty: '1', descriptions: ['Album', 'Club Edition'] }],
        },
      },
    ],
    nextId: 90000,
  }
}

let state: Promise<State> | null = null
const load = () => (state ??= getSetting<State>(STATE_KEY).then((s) => s ?? initialState()))
const save = async (s: State) => setSetting(STATE_KEY, s)

const json = (data: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const notFound = () => json({ message: 'Not found' }, 404)

// What the collection page needs, built from a full release
function basicInfo(r: Release) {
  return {
    id: r.id,
    master_id: r.master_id ?? 0,
    title: r.title,
    year: r.year ?? 0,
    thumb: r.thumb,
    cover_image: r.images?.[0]?.uri ?? r.thumb,
    artists: r.artists,
    labels: r.labels,
    formats: r.formats,
    genres: r.genres,
    styles: r.styles,
  }
}

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Made-up plays: most records a few times over the past year or so, some never
function demoPlays(items: CollectionItem[], now = Date.now()) {
  // picked by release id, so the local log and the Discogs fields always agree
  return items.flatMap((item) => {
    if (item.id % 5 === 4) return []
    const count = 1 + ((item.id * 13) % 9)
    const shelved = item.id % 7 === 3 ? 380 : 0 // a few that haven't been on in over a year
    return Array.from({ length: count }, (_, j) => ({
      instanceId: item.instance_id,
      releaseId: item.id,
      at: now - (((item.id * 7 + j * 37) % 420) + 1 + shelved) * DAY - ((item.id + j) % 12) * 3_600_000,
      before: {},
    }))
  })
}

// A made-up but stable estimate, so the sample collection has a value
const demoValue = (releaseIds: number[]) => releaseIds.reduce((n, id) => n + demoPrice(id), 0)
export const currentDemoValue = async () => demoValue((await load()).items.map((i) => i.id))
export const currentDemoPlays = async () => demoPlays((await load()).items)
export const currentDemoCollection = async () => {
  const s = await load()
  return { items: s.items, wants: s.wants }
}

// what every list answers with. Everything is on one page here.
const listOf = (key: string, all: unknown[], perPage = all.length) =>
  json({ pagination: { page: 1, pages: 1, per_page: perPage, items: all.length, urls: {} }, [key]: all })

type Asked = {
  s: State
  ids: { folder: number; release: number; instance: number; field: number; master: number } // the ones in the address
  body: { name?: string; rating?: number; folder_id?: number; value?: string }
  params: URLSearchParams
}
type Route = [method: string, path: string, answer: (asked: Asked) => Response | Promise<Response>]

const countIn = (s: State, folder: number) => s.items.filter((i) => i.folder_id === folder).length

// One line per kind of request, with a colon before each number in the address
const mine = `/users/${DEMO_USER}`
const instance = `${mine}/collection/folders/:folder/releases/:release/instances/:instance`
const ROUTES: Route[] = [
  ['GET', '/oauth/identity', () => json({ id: 0, username: DEMO_USER })],
  ['GET', mine, () => json({ username: DEMO_USER, uri: '', curr_abbr: 'USD' })],
  ['GET', `${mine}/collection/fields`, () => json({ fields: DEMO_FIELDS })],
  ['GET', `${mine}/collection/value`, value],

  ['GET', `${mine}/collection/folders`, folders],
  ['POST', `${mine}/collection/folders`, addFolder],
  ['POST', `${mine}/collection/folders/:folder`, renameFolder],
  ['DELETE', `${mine}/collection/folders/:folder`, deleteFolder],

  ['GET', `${mine}/collection/folders/0/releases`, ({ s }) => listOf('releases', s.items)],
  [
    'GET',
    `${mine}/collection/releases/:release`,
    ({ s, ids }) =>
      listOf(
        'releases',
        s.items.filter((i) => i.id === ids.release),
        50,
      ),
  ],
  ['POST', `${mine}/collection/folders/:folder/releases/:release`, addRecord],
  ['POST', instance, changeRecord],
  ['DELETE', instance, removeRecord],
  ['POST', `${instance}/fields/:field`, changeField],

  ['GET', `${mine}/wants`, ({ s }) => listOf('wants', s.wants, 100)],
  ['PUT', `${mine}/wants/:release`, addWant],
  ['DELETE', `${mine}/wants/:release`, removeWant],

  ['GET', '/releases/:release', ({ ids }) => found(catalogReleaseOrDate(ids.release))],
  ['GET', '/masters/:master', ({ ids }) => found(catalogMaster(ids.master))],
  ['GET', '/marketplace/stats/:release', ({ ids }) => json(demoStats(ids.release))],
  // the first page has everything
  [
    'GET',
    '/database/search',
    async ({ params }) => {
      const asked = Object.fromEntries(params)
      if (Number(params.get('page') ?? 1) > 1) return listOf('results', [])
      return listOf('results', asked.type === 'master' ? await searchAlbums(asked.artist) : searchCatalog(asked))
    },
  ],
]

function value({ s }: Asked) {
  const median = demoValue(s.items.map((i) => i.id))
  return json({ minimum: usd(median * 0.55), median: usd(median), maximum: usd(median * 1.6) })
}

function folders({ s }: Asked) {
  const all = { id: 0, name: 'All', count: s.items.length }
  return json({ folders: [all, ...s.folders.map((f) => ({ ...f, count: countIn(s, f.id) }))] })
}

async function addFolder({ s, body }: Asked) {
  const folder = { id: s.nextId++, name: body.name ?? 'New crate' }
  s.folders.push(folder)
  await save(s)
  return json({ ...folder, count: 0 }, 201)
}

async function renameFolder({ s, ids: { folder: id }, body }: Asked) {
  const folder = s.folders.find((f) => f.id === id)
  if (!folder) return notFound()
  folder.name = body.name ?? folder.name
  await save(s)
  return json({ ...folder, count: countIn(s, id) })
}

async function deleteFolder({ s, ids: { folder: id } }: Asked) {
  if (!s.folders.some((f) => f.id === id)) return notFound()
  if (countIn(s, id)) return json({ message: 'Folder must be empty' }, 409)
  s.folders = s.folders.filter((f) => f.id !== id)
  return saved(s)
}

async function addRecord({ s, ids: { folder, release: releaseId } }: Asked) {
  const release = catalogRelease(releaseId)
  if (!release) return missing(releaseId)
  const item: CollectionItem = {
    id: releaseId,
    instance_id: s.nextId++,
    folder_id: folder,
    date_added: new Date().toISOString(),
    rating: 0,
    basic_information: basicInfo(release),
    notes: [],
  }
  s.items.unshift(item)
  await save(s)
  return json({ instance_id: item.instance_id, resource_url: '' }, 201)
}

const itemOf = ({ s, ids }: Asked) => s.items.find((i) => i.instance_id === ids.instance)

function changeRecord(asked: Asked) {
  const item = itemOf(asked)
  if (!item) return notFound()
  const { rating, folder_id } = asked.body
  if (rating !== undefined) item.rating = rating
  if (folder_id !== undefined) item.folder_id = folder_id
  return saved(asked.s)
}

function changeField(asked: Asked) {
  const item = itemOf(asked)
  if (!item) return notFound()
  const field_id = asked.ids.field
  const { value } = asked.body
  item.notes = [...(item.notes ?? []).filter((n) => n.field_id !== field_id), ...(value ? [{ field_id, value }] : [])]
  return saved(asked.s)
}

function removeRecord(asked: Asked) {
  const item = itemOf(asked)
  if (!item) return notFound()
  asked.s.items = asked.s.items.filter((i) => i !== item)
  return saved(asked.s)
}

async function addWant({ s, ids: { release: id } }: Asked) {
  const release = catalogRelease(id)
  if (!release) return missing(id)
  const want = { id, basic_information: basicInfo(release) } as unknown as WantItem
  s.wants = [...s.wants.filter((w) => w.id !== id), want]
  await save(s)
  return json(want, 201)
}

function removeWant({ s, ids: { release: id } }: Asked) {
  s.wants = s.wants.filter((w) => w.id !== id)
  return saved(s)
}

const found = (x: unknown) => (x ? json(x) : notFound())
const missing = (releaseId: number) => json({ message: `Couldn’t load release ${releaseId}` }, 404)

async function saved(s: State) {
  await save(s)
  return json(null, 204)
}

const matchers = ROUTES.map(([method, path, answer]) => ({
  method,
  answer,
  path: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>\\d+)')}$`),
}))

async function handle(url: URL, method: string, body: Asked['body']): Promise<Response> {
  for (const route of matchers) {
    const hit = method === route.method && url.pathname.match(route.path)
    if (!hit) continue
    const ids = Object.fromEntries(Object.entries(hit.groups ?? {}).map(([k, v]) => [k, Number(v)])) as Asked['ids']
    return route.answer({ s: await load(), ids, body, params: url.searchParams })
  }
  return notFound()
}

export function createDemoFetch(realFetch: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.origin !== API) return realFetch(input, init)
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    return handle(url, method, body)
  }
}

// for tests
export const resetDemo = () => {
  state = null
}
