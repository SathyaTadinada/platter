import { describe, expect, it } from 'vitest'
import demo from '../../tests/fixtures/collection-demo.json'
import search from '../../tests/fixtures/search-barcode.json'
import type { CollectionPage, SearchResponse } from '../api/discogs/types'
import { itemFromSearch, toLibraryItem, wantFromApi } from './items'

const { releases } = demo as unknown as CollectionPage

describe('toLibraryItem', () => {
  it('flattens a collection item', () => {
    const i = toLibraryItem(releases.find((x) => x.basic_information.title === 'Kind Of Blue')!)
    expect(i.artist).toBe('Miles Davis')
    expect(i.formatNames).toContain('Vinyl')
    expect(i.genres).toContain('Jazz')
    expect(i.fields[1]).toBeTruthy()
  })
})

describe('itemFromSearch', () => {
  it('builds a library item from a search result', () => {
    const r = (search as SearchResponse).results[0]
    const i = itemFromSearch(r, 9, 1, new Date('2026-10-13T00:00:00Z'))
    expect(i).toMatchObject({ instanceId: 9, releaseId: r.id, artist: 'Genesis', title: 'Invisible Touch', folderId: 1 })
    expect(i.dateAdded).toBe('2026-10-13T00:00:00.000Z')
  })
})

describe('wantFromApi', () => {
  it('keeps the large cover as well as the thumb, for profiles', () => {
    const r = releases[0]
    const want = wantFromApi({ id: r.id, date_added: r.date_added, basic_information: r.basic_information })
    expect(want.cover).toBe(r.basic_information.cover_image)
    expect(want.thumb).toBe(r.basic_information.thumb)
  })
})
