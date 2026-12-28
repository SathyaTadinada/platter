import type { DiscogsClient } from '../../api/discogs/client'
import { searchReleases } from '../../api/discogs/endpoints'
import type { SearchResult } from '../../api/discogs/types'
import { db } from '../../db/db'
import { lookupBarcode, type LookupResult } from '../../lib/lookup'
import { asResult, ownMatches, searchesFor } from '../../lib/search'

// pages: how many each of the two searches has (see searchesFor)
// runout: what was typed matched no catalog number, only a runout
export type Searched = LookupResult | { kind: 'search'; results: SearchResult[]; pages: number[]; runout?: boolean }

// each release once, in the place it first came up
export const byId = (rs: SearchResult[]) => [...new Map(rs.map((r) => [r.id, r])).values()]

export async function search(client: DiscogsClient, params: URLSearchParams): Promise<Searched> {
  const barcode = params.get('barcode')
  if (barcode) return lookupBarcode(client, barcode)
  const catno = params.get('catno')
  if (catno) return searchCatno(client, params, catno)
  const first = await searchPage(client, params, 1)
  return { kind: 'search', ...first, results: await ownFirst(params, first.results) }
}

// What's etched near the label is easy to take for the catalog number, and often starts with it.
// Discogs keeps runouts with a release's other identifiers, which its barcode search covers, so
// the same text goes there too. Pressings whose runout has it come first.
async function searchCatno(client: DiscogsClient, params: URLSearchParams, catno: string): Promise<Searched> {
  const [byCatno, byRunout] = await Promise.all([
    searchReleases(client, searchesFor(params)[0]),
    searchReleases(client, { barcode: catno }).catch(() => null),
  ])
  const etched = byRunout?.results ?? []
  const results = [...etched, ...byCatno.results]
  return {
    kind: 'search',
    // when only runouts matched, their order is what matters
    results: byCatno.results.length ? await ownFirst(params, results) : byId(results),
    pages: [byCatno.pagination?.pages ?? 1],
    runout: !byCatno.results.length && etched.length > 0,
  }
}

// One page of the search, with the second one's after it when there is one
export async function searchPage(client: DiscogsClient, params: URLSearchParams, page: number, pages = [1, 1]) {
  const [main, second] = searchesFor(params)
  const [r, extra] = await Promise.all([
    page > pages[0] ? null : searchReleases(client, main, page),
    !second || page > pages[1] ? null : searchReleases(client, second, page).catch(() => null),
  ])
  const results = [...(r?.results ?? []), ...(extra?.results ?? [])]
  return { results, pages: page > 1 ? pages : [r?.pagination?.pages ?? 1, extra?.pagination?.pages ?? 1] }
}

// Your own records that match go first. Discogs' version takes over once the page it's on is loaded.
async function ownFirst(params: URLSearchParams, results: SearchResult[]) {
  const mine = ownMatches(params, await db.collection.toArray())
  const contents = await db.contents.bulkGet(mine.map((i) => i.releaseId))
  const own = mine.map((i, n) => asResult(i, contents[n]?.credits.find((c) => c.role === 'Country')?.name))
  return byId([...own, ...results])
}
