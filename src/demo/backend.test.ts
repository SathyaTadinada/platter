import { beforeEach, describe, expect, it } from 'vitest'
import { routeFetch } from '../../tests/helpers'
import { db } from '../db/db'
import { createDemoFetch, resetDemo } from './backend'
import { catalogRelease, searchCatalog } from './catalog'

const API = 'https://api.discogs.com'
const call = async (f: typeof fetch, method: string, path: string, body?: unknown) => {
  const res = await f(API + path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, data: res.status === 204 ? null : await res.json() }
}

let real: ReturnType<typeof routeFetch>
let f: typeof fetch

beforeEach(async () => {
  await db.settings.clear()
  resetDemo()
  real = routeFetch([])
  f = createDemoFetch(real.fn)
})

// a record in the demo's catalog that isn't in the sample collection
const other = () => searchCatalog({ artist: 'Kate Bush', release_title: 'Hounds Of Love' })[0].id

describe('demo backend', () => {
  it('starts with the sample collection', async () => {
    const { data } = await call(f, 'GET', '/users/demo/collection/folders/0/releases?per_page=100&page=1')
    expect(data.releases).toHaveLength(40)
    const folders = (await call(f, 'GET', '/users/demo/collection/folders')).data.folders
    expect(folders.map((x: { name: string }) => x.name)).toEqual(['All', 'Uncategorized', 'Shelf'])
  })

  it("adds a record from the catalog's details, then edits and removes it", async () => {
    const r = other()
    const add = await call(f, 'POST', `/users/demo/collection/folders/1/releases/${r}`)
    expect(add.status).toBe(201)
    const id = add.data.instance_id
    await call(f, 'POST', `/users/demo/collection/folders/1/releases/${r}/instances/${id}/fields/5`, { value: '$12.00' })
    await call(f, 'POST', `/users/demo/collection/folders/1/releases/${r}/instances/${id}`, { rating: 4, folder_id: 2 })

    const owned = (await call(f, 'GET', `/users/demo/collection/releases/${r}`)).data.releases
    expect(owned[0]).toMatchObject({ rating: 4, folder_id: 2, notes: [{ field_id: 5, value: '$12.00' }] })
    expect(owned[0].basic_information.title).toBe('Hounds Of Love')

    await call(f, 'DELETE', `/users/demo/collection/folders/2/releases/${r}/instances/${id}`)
    expect((await call(f, 'GET', `/users/demo/collection/releases/${r}`)).data.releases).toHaveLength(0)
  })

  it('creates and renames crates, and only deletes empty ones', async () => {
    const made = (await call(f, 'POST', '/users/demo/collection/folders', { name: 'Jazz' })).data
    expect((await call(f, 'POST', `/users/demo/collection/folders/${made.id}`, { name: 'Jazz LPs' })).data.name).toBe('Jazz LPs')
    expect((await call(f, 'DELETE', '/users/demo/collection/folders/2')).status).toBe(409) // Shelf has records
    expect((await call(f, 'DELETE', `/users/demo/collection/folders/${made.id}`)).status).toBe(204)
  })

  it('keeps changes across reloads of the page', async () => {
    await call(f, 'POST', '/users/demo/collection/folders', { name: 'Kept' })
    resetDemo()
    const folders = (await call(createDemoFetch(real.fn), 'GET', '/users/demo/collection/folders')).data.folders
    expect(folders.some((x: { name: string }) => x.name === 'Kept')).toBe(true)
  })

  it('answers catalog requests itself, never asking Discogs', async () => {
    const r = catalogRelease(other())!
    expect((await call(f, 'GET', `/releases/${r.id}`)).data.tracklist.length).toBeGreaterThan(0)
    expect((await call(f, 'GET', `/masters/${r.master_id}`)).data.year).toBeGreaterThan(1900)
    expect((await call(f, 'GET', `/marketplace/stats/${r.id}?curr_abbr=USD`)).data).toHaveProperty('num_for_sale')
    const byTitle = (await call(f, 'GET', '/database/search?artist=kate+bush&q=hounds&type=release&per_page=50&page=1')).data.results
    expect(byTitle[0]).toMatchObject({ id: r.id, title: 'Kate Bush - Hounds Of Love' })
    expect(byTitle[0].thumb).toBeTruthy()
    expect((await call(f, 'GET', '/database/search?barcode=075678164125')).data.results[0].id).toBe(10176645)
    // someone credited on a song, who isn't the record's artist
    const credited = (await call(f, 'GET', '/database/search?credit=quincy+jones&year=1980-1989&type=release&per_page=50&page=1')).data
      .results
    expect(credited.map((x: { title: string }) => x.title)).toContain('Michael Jackson - Thriller')
    expect((await call(f, 'GET', '/releases/1')).status).toBe(404)
    expect(real.calls).toHaveLength(0)
  })

  it('removes wantlist entries', async () => {
    expect((await call(f, 'GET', '/users/demo/wants?per_page=100&page=1')).data.wants).toHaveLength(1)
    await call(f, 'DELETE', '/users/demo/wants/10176645')
    expect((await call(f, 'GET', '/users/demo/wants?per_page=100&page=1')).data.wants).toHaveLength(0)
  })
})
