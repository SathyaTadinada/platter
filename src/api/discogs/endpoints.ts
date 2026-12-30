import { DISCOGS_MAX_AGE, readCatalog } from '../../db/cache'
import { db } from '../../db/db'
import { buildUrl, DiscogsError, OfflineError, type DiscogsClient } from './client'
import type {
  AddResponse,
  CollectionValue,
  CollectionPage,
  FieldsResponse,
  Folder,
  FoldersResponse,
  IdentityResponse,
  MarketplaceStats,
  PriceSuggestions,
  Release,
  SearchParams,
  SearchResponse,
  SearchResult,
  Track,
  UserProfile,
  WantsPage,
} from './types'

const u = (username: string) => `/users/${encodeURIComponent(username)}`

export const getIdentity = (c: DiscogsClient) => c.get<IdentityResponse>('/oauth/identity')

export const getProfile = (c: DiscogsClient, username: string) => c.get<UserProfile>(u(username), undefined, DISCOGS_MAX_AGE)

// So the next look at a profile asks Discogs again
export const forgetProfile = (username: string) => db.cache.delete(`discogs:${buildUrl(u(username))}`)

export const searchReleases = (c: DiscogsClient, params: SearchParams, page = 1) =>
  c.get<SearchResponse>('/database/search', { ...params, type: 'release', per_page: 50, page }, DISCOGS_MAX_AGE)

const ALBUM_PAGES = 5 // of 100

// Everything filed as an album for an artist. Ones that only came out once have no master, so for anyone with
// few enough releases to see all at once, those are looked through too.
export async function getAlbums(c: DiscogsClient, artist: string): Promise<{ results: SearchResult[]; more: boolean }> {
  const ask = (type: 'master' | 'release', page = 1) =>
    c.get<SearchResponse>('/database/search', { type, artist, format: 'Album', per_page: 100, page }, DISCOGS_MAX_AGE)
  const [first, releases] = await Promise.all([ask('master'), ask('release')])
  const { pages } = first.pagination
  const rest = await Promise.all(Array.from({ length: Math.min(pages, ALBUM_PAGES) - 1 }, (_, i) => ask('master', i + 2)))
  const once = releases.pagination.pages > 1 ? [] : releases.results.filter((r) => !r.master_id)
  return { results: [...[first, ...rest].flatMap((r) => r.results), ...once], more: pages > ALBUM_PAGES }
}

// Kept a month without its photos (see readCatalog). photos: when they're needed, as on a page that
// shows them or for a record's cover.
export const getRelease = (c: DiscogsClient, id: number, { photos = false } = {}) =>
  c.request<Release>('GET', `/releases/${id}`, { catalog: photos ? 'whole' : 'trimmed' })

// The one saved from last time, if there is one, without asking Discogs
export const savedRelease = (id: number) => readCatalog<Release>(`catalog:${buildUrl(`/releases/${id}`)}`, false)

export const getMaster = (c: DiscogsClient, id: number) =>
  c.get<{ id: number; year?: number; main_release?: number; tracklist?: Track[] }>(`/masters/${id}`)

export const getOwnedInstances = (c: DiscogsClient, username: string, releaseId: number) =>
  c.get<CollectionPage>(`${u(username)}/collection/releases/${releaseId}`)

export const getFolders = (c: DiscogsClient, username: string) => c.get<FoldersResponse>(`${u(username)}/collection/folders`)

export const getFields = (c: DiscogsClient, username: string) => c.get<FieldsResponse>(`${u(username)}/collection/fields`)

export const getCollectionPage = (c: DiscogsClient, username: string, page: number) =>
  c.get<CollectionPage>(`${u(username)}/collection/folders/0/releases`, { per_page: 100, page })

// The records added last, and how many there are in all
export const getNewest = (c: DiscogsClient, username: string) =>
  c.get<CollectionPage>(`${u(username)}/collection/folders/0/releases`, { per_page: 25, page: 1, sort: 'added', sort_order: 'desc' })

export const getWantsPage = (c: DiscogsClient, username: string, page: number) =>
  c.get<WantsPage>(`${u(username)}/wants`, { per_page: 100, page })

// Copies added from here, and adds that ended without an answer: when they started, and the copies
// known by then
const added = new Set<number>()
const unanswered = new Map<string, { since: number; known: number[] }>()

// Discogs adds another copy every time it's asked, so before asking again after no answer, this looks for
// a copy the first try left
export async function addToFolder(
  c: DiscogsClient,
  username: string,
  folderId: number,
  releaseId: number,
): Promise<{ instance_id: number }> {
  const path = `${u(username)}/collection/folders/${folderId}/releases/${releaseId}`
  const before = unanswered.get(path)
  const { since, known } = before ?? {
    since: Date.now(),
    known: await db.collection.where('releaseId').equals(releaseId).primaryKeys(),
  }
  const landed = async () => {
    const { releases } = await getOwnedInstances(c, username, releaseId)
    // a minute of slack for a clock that's a little ahead of Discogs'
    return releases.find(
      (r) =>
        r.folder_id === folderId &&
        !known.includes(r.instance_id) &&
        !added.has(r.instance_id) &&
        Date.parse(r.date_added) >= since - 60_000,
    )
  }
  try {
    const copy = (before && (await landed())) ?? (await c.request<AddResponse>('POST', path, { landed }))
    unanswered.delete(path)
    added.add(copy.instance_id)
    return copy
  } catch (e) {
    if (e instanceof OfflineError || (e instanceof DiscogsError && e.status >= 500)) unanswered.set(path, { since, known })
    else unanswered.delete(path)
    throw e
  }
}

export const setFieldValue = (c: DiscogsClient, username: string, target: InstanceTarget, fieldId: number, value: string) =>
  c.request<null>('POST', `${instancePath(username, target)}/fields/${fieldId}`, { body: { value } })

export const addWant = (c: DiscogsClient, username: string, releaseId: number) =>
  c.request<{ id: number }>('PUT', `${u(username)}/wants/${releaseId}`)

export const removeWant = (c: DiscogsClient, username: string, releaseId: number) =>
  c.request<null>('DELETE', `${u(username)}/wants/${releaseId}`)

// Not cached here: the prices table keeps them, with the time they were fetched
export const getMarketplaceStats = (c: DiscogsClient, releaseId: number, currency: string) =>
  c.get<MarketplaceStats>(`/marketplace/stats/${releaseId}`, { curr_abbr: currency })

// Needs seller settings filled in on Discogs; 404 otherwise
export const getPriceSuggestions = (c: DiscogsClient, releaseId: number) =>
  c.get<PriceSuggestions>(`/marketplace/price_suggestions/${releaseId}`)

// fresh skips the cache, e.g. after records were added or removed
export const getCollectionValue = (c: DiscogsClient, username: string, fresh = false) =>
  c.get<CollectionValue>(`${u(username)}/collection/value`, undefined, fresh ? 1 : DISCOGS_MAX_AGE)

export type InstanceTarget = { folderId: number; releaseId: number; instanceId: number }

const instancePath = (username: string, t: InstanceTarget) =>
  `${u(username)}/collection/folders/${t.folderId}/releases/${t.releaseId}/instances/${t.instanceId}`

// Change rating (0-5) and/or move to another folder
export const editInstance = (c: DiscogsClient, username: string, t: InstanceTarget, changes: { rating?: number; folder_id?: number }) =>
  c.request<null>('POST', instancePath(username, t), {
    body: changes,
    // once moved, it isn't found in the old folder any more
    landed: async () => {
      if (changes.folder_id === undefined) return undefined
      const { releases } = await getOwnedInstances(c, username, t.releaseId)
      return releases.some((r) => r.instance_id === t.instanceId && r.folder_id === changes.folder_id) ? null : undefined
    },
  })

// Discogs turns down ratings from some accounts, new ones at least, while still answering that it worked (their
// own site does the same). So a rating is read back, until one is known to have been kept.
const keepsRatings = new WeakSet<DiscogsClient>()

export async function rateInstance(c: DiscogsClient, username: string, t: InstanceTarget, rating: number) {
  await editInstance(c, username, t, { rating })
  if (!rating || keepsRatings.has(c)) return
  for (const wait of [0, 1500]) {
    if (wait) await c.sleep(wait) // in case it was only slow to show
    const now = await getOwnedInstances(c, username, t.releaseId).catch(() => null)
    if (!now) return // can't tell
    if (now.releases.find((r) => r.instance_id === t.instanceId)?.rating === rating) return void keepsRatings.add(c)
  }
  throw new DiscogsError(422, 'Discogs isn’t saving ratings from your account.')
}

export const deleteInstance = (c: DiscogsClient, username: string, t: InstanceTarget) =>
  c.request<null>('DELETE', instancePath(username, t))

// Crates are Discogs collection folders
export const createFolder = (c: DiscogsClient, username: string, name: string) =>
  c.request<Folder>('POST', `${u(username)}/collection/folders`, { body: { name } })

export const renameFolder = (c: DiscogsClient, username: string, folderId: number, name: string) =>
  c.request<Folder>('POST', `${u(username)}/collection/folders/${folderId}`, { body: { name } })

// Discogs only deletes empty folders
export const deleteFolder = (c: DiscogsClient, username: string, folderId: number) =>
  c.request<null>('DELETE', `${u(username)}/collection/folders/${folderId}`)
