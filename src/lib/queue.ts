import { DiscogsError, OfflineError } from '../api/discogs/client'
import type { InstanceTarget } from '../api/discogs/endpoints'
import type { SearchResult } from '../api/discogs/types'
import { db, type LibraryItem, type MasterYear, type QueueItem, type ReleaseSummary } from '../db/db'
import { digitsOnly } from './barcode'
import { deviceId } from './device'
import { rememberBarcode } from './barcodes'
import { fieldValueFits, type ImportPlan, type ImportRow } from './csv'
import { sentences, toCard } from './format'
import { itemFromSearch } from './items'
import type { FieldMatch } from './fields'
import type { LookupResult } from './lookup'
import { mergeMetadata, planFieldWrites, type Metadata } from './metadata'

function summaryFromSearch(r: SearchResult): ReleaseSummary {
  const { id, masterId, title, artist, thumb, label, catno, year, format } = toCard(r)
  return { id, masterId, title, artist, thumb, label, catno, year, format }
}

// ---- adding to the queue ----

export async function enqueueBarcode(raw: string, source: 'scan' | 'typed', now = Date.now()): Promise<number> {
  return db.queue.add({ createdAt: now, source, status: 'pending', barcode: digitsOnly(raw) }) as Promise<number>
}

export async function enqueueCsv(rows: ImportRow[], plan: ImportPlan, now = Date.now()): Promise<number> {
  const items: QueueItem[] = rows.map((r, i) => {
    const fields: Record<number, string> = {}
    for (const [name, value] of Object.entries(r.fields)) {
      const f = plan.fieldMap[name]
      if (f && fieldValueFits(f, value)) fields[f.id] = value
    }
    return {
      createdAt: now + i, // keeps file order
      source: 'csv',
      status: 'ready',
      release: {
        id: r.releaseId,
        title: r.title || `Release ${r.releaseId}`,
        artist: r.artist,
        label: r.label,
        catno: r.catno,
        year: r.year,
        format: r.format,
      },
      folderId: r.folderName ? plan.folderMap[r.folderName]?.id : undefined,
      rating: r.rating,
      fields,
    }
  })
  await db.queue.bulkAdd(items)
  await seedMasterYears(rows, now)
  return items.length
}

// What a file can add to copies already in the collection: values for fields that are empty on the
// copy, and a rating where it has none. With replace, values that differ from the copy's are taken
// too, and the copy's are kept in `was` to show what changes. A file's rows pair up with copies of the
// same release in the order they were added; extra rows have no copy to fill.
export function planFills(
  rows: ImportRow[],
  plan: ImportPlan,
  copies: LibraryItem[],
  { replace = false, now = Date.now() } = {},
): QueueItem[] {
  const free = new Map<number, LibraryItem[]>()
  for (const c of [...copies].sort((a, b) => a.dateAdded.localeCompare(b.dateAdded))) {
    free.set(c.releaseId, [...(free.get(c.releaseId) ?? []), c])
  }
  const fills: QueueItem[] = []
  for (const [i, r] of rows.entries()) {
    const copy = free.get(r.releaseId)?.shift()
    if (!copy) continue
    const fields: Record<number, string> = {}
    const was: NonNullable<QueueItem['was']> = { fields: {} }
    for (const [name, value] of Object.entries(r.fields)) {
      const f = plan.fieldMap[name]
      if (!f) continue
      const mine = copy.fields[f.id]?.trim()
      if (!value.trim() || value.trim() === mine || !fieldValueFits(f, value)) continue
      if (!mine) fields[f.id] = value
      else if (replace) {
        fields[f.id] = value
        was.fields[f.id] = mine
      }
    }
    let rating: number | undefined
    if (r.rating && r.rating !== copy.rating && (!copy.rating || replace)) {
      rating = r.rating
      if (copy.rating) was.rating = copy.rating
    }
    if (!Object.keys(fields).length && !rating) continue
    fills.push({
      createdAt: now + i,
      source: 'csv',
      status: 'ready',
      fill: true,
      instanceId: copy.instanceId,
      folderId: copy.folderId,
      release: {
        id: copy.releaseId,
        masterId: copy.masterId || undefined,
        title: copy.title,
        artist: copy.artist,
        thumb: copy.thumb,
        label: copy.label,
        catno: copy.catno,
        year: copy.year ? String(copy.year) : undefined,
        format: copy.format,
      },
      rating,
      fields,
      ...(Object.keys(was.fields).length || was.rating ? { was } : {}),
    })
  }
  return fills
}

// A record of someone else's, from their profile or your household
export type Theirs = {
  id: number
  title: string
  artist: string
  year?: number
  label?: string
  format?: string
  thumb?: string
  from: string
}

// Someone else's records, as Batch items. Ones already waiting in the batch
// are left out, and ones already in the collection unless another copy is wanted. Returns how many
// went in.
export async function enqueueTheirs(
  picked: Theirs[],
  {
    copies = false,
    now = Date.now(),
    details,
  }: {
    copies?: boolean
    now?: number
    // what to bring over from their copy of each, already matched to this account's fields
    details?: (id: number) => { fields: Record<number, string>; rating?: number }
  } = {},
): Promise<number> {
  const waiting = await waitingInBatch()
  const owned = new Set((await db.collection.toArray()).map((c) => c.releaseId))
  const seen = new Set<number>()
  const items: QueueItem[] = []
  for (const r of picked) {
    if (waiting.releases.has(r.id) || seen.has(r.id) || (!copies && owned.has(r.id))) continue
    seen.add(r.id)
    const theirs = details?.(r.id)
    items.push({
      createdAt: now + items.length,
      source: 'csv',
      from: r.from,
      status: 'ready',
      release: {
        id: r.id,
        title: r.title,
        artist: r.artist,
        year: r.year ? String(r.year) : undefined,
        label: r.label,
        format: r.format,
        thumb: r.thumb,
      },
      fields: theirs?.fields ?? {},
      rating: theirs?.rating || undefined,
    })
  }
  await db.queue.bulkAdd(items)
  return items.length
}

// Records already waiting in the batch, so importing the same file twice doesn't queue them twice:
// releases waiting to be added, and copies waiting to be filled in
export async function waitingInBatch(): Promise<{ releases: Set<number>; copies: Set<number> }> {
  const waiting = (await db.queue.toArray()).filter((i) => i.status !== 'added')
  return {
    releases: new Set(waiting.filter((i) => !i.fill && i.release).map((i) => i.release!.id)),
    copies: new Set(waiting.filter((i) => i.fill && i.instanceId).map((i) => i.instanceId!)),
  }
}

// Years that came with the file, for albums Platter doesn't have one for yet
async function seedMasterYears(rows: ImportRow[], now: number) {
  const known = new Set((await db.masters.toArray()).map((m) => m.masterId))
  const seeds = new Map<number, MasterYear>()
  for (const r of rows) {
    if (!r.masterId || !r.originalYear || known.has(r.masterId)) continue
    seeds.set(r.masterId, { masterId: r.masterId, year: r.originalYear, ...(r.originalDate && { date: r.originalDate }), at: now })
  }
  await db.masters.bulkPut([...seeds.values()])
}

export async function chooseRelease(id: number, r: SearchResult) {
  await db.queue.update(id, { status: 'ready', release: summaryFromSearch(r), raw: r, error: undefined })
}

// After a reload, anything mid-flight goes back to where it can safely restart. With cloud sync,
// a record another device is adding is left to that device.
export async function resetInterrupted(me = deviceId()) {
  await db.queue.where('status').equals('looking').modify({ status: 'pending' })
  await db.queue
    .where('status')
    .equals('adding')
    .filter((i) => !i.addingBy || i.addingBy === me)
    .modify({ status: 'ready', addingBy: undefined })
}

// How long a record can sit on another device's "adding" before this one may take it over
export const STUCK_AFTER = 15 * 60 * 1000

export const addingElsewhere = (i: QueueItem, me = deviceId()) => i.status === 'adding' && Boolean(i.addingBy) && i.addingBy !== me

// Takes over a record another device started adding and never finished. Its start time stays, so
// the add checks Discogs for a copy that device may have added before stopping.
export async function takeOver(id: number) {
  await db.queue.update(id, { status: 'ready', addingBy: undefined })
}

// what MusicBrainz says a barcode is, when Discogs didn't find it or found it through MusicBrainz
function guessFrom(r: LookupResult): string | undefined {
  const mb = r.kind === 'musicbrainz' ? r.mb : r.kind === 'none' ? r.mb[0] : undefined
  return mb && `${mb.artist} – ${mb.title}`
}

const byAge = (status: QueueItem['status']) => db.queue.where('status').equals(status).sortBy('createdAt')

// left: for adds, how many Discogs requests the records still to go will take
type Progress = (done: number, total: number, left?: number) => void
type RunOpts = { onProgress?: Progress; shouldStop?: () => boolean }
export type RunEnd = 'done' | 'offline' | 'stopped'

// ---- looking up barcodes ----

export async function lookupPending(lookup: (barcode: string) => Promise<LookupResult>, opts: RunOpts = {}): Promise<RunEnd> {
  let done = 0
  for (;;) {
    if (opts.shouldStop?.()) return 'stopped'
    const [item] = await byAge('pending')
    if (!item) return 'done'
    const total = done + (await db.queue.where('status').equals('pending').count())
    opts.onProgress?.(done, total)
    await db.queue.update(item.id!, { status: 'looking' })
    try {
      const r = await lookup(item.barcode ?? '')
      const results = r.kind === 'none' ? [] : r.results
      const guess = guessFrom(r)
      const via = r.kind === 'none' ? undefined : r.kind
      if (results.length === 1) {
        await db.queue.update(item.id!, {
          status: 'ready',
          candidates: results,
          via,
          guess,
          release: summaryFromSearch(results[0]),
          raw: results[0],
        })
      } else if (results.length > 1) {
        await db.queue.update(item.id!, { status: 'choose', candidates: results, via, guess })
      } else {
        await db.queue.update(item.id!, { status: 'notfound', guess })
      }
    } catch (e) {
      if (e instanceof OfflineError) {
        await db.queue.update(item.id!, { status: 'pending' })
        return 'offline'
      }
      await db.queue.update(item.id!, { status: 'failed', error: (e as Error).message })
    }
    done++
    opts.onProgress?.(done, total)
  }
}

// ---- adding to the collection ----

export type AddDeps = {
  addToFolder: (folderId: number, releaseId: number) => Promise<number>
  setField: (t: InstanceTarget, fieldId: number, value: string) => Promise<unknown>
  setRating: (t: InstanceTarget, rating: number) => Promise<unknown>
  removeWant: (releaseId: number) => Promise<unknown>
  ownedInstances: (releaseId: number) => Promise<{ instance_id: number; date_added: string; folder_id: number }[]>
}

export type AddOpts = RunOpts & {
  folderId: number
  removeFromWantlist: boolean
  wants: Set<number>
  // with cloud sync: false when another device has started on this record
  claim?: (item: QueueItem, startedAt: number) => Promise<boolean>
}

const leavesWantlist = (item: QueueItem, opts: Pick<AddOpts, 'removeFromWantlist' | 'wants'>) =>
  !item.fill && opts.removeFromWantlist && opts.wants.has(item.release?.id ?? 0)

// What adding a record costs in Discogs requests: the add itself, one per field (Discogs sets them
// one at a time), the rating, and taking it off the wantlist. Most of a batch's time goes on these,
// at the rate Discogs allows.
export const requestsFor = (item: QueueItem, opts: Pick<AddOpts, 'removeFromWantlist' | 'wants'>) =>
  (item.instanceId ? 0 : 1) + Object.keys(item.fields ?? {}).length + (item.rating ? 1 : 0) + (leavesWantlist(item, opts) ? 1 : 0)

// The copy an add that got interrupted made, if it got that far
async function madeBefore(item: QueueItem, deps: AddDeps): Promise<number | undefined> {
  if (!item.addStartedAt) return
  const owned = await deps.ownedInstances(item.release!.id)
  // copies other rows of the batch added aren't this one's
  const taken = new Set((await db.queue.toArray()).map((q) => q.instanceId))
  const since = item.addStartedAt - 60_000
  return owned.find((o) => !taken.has(o.instance_id) && new Date(o.date_added).getTime() >= since)?.instance_id
}

// Adds one record to Discogs and to the collection here, or fills in the copy it's for. False when they
// signed out partway, so nothing more is saved here.
async function addOne(item: QueueItem, folderId: number, deps: AddDeps, opts: AddOpts): Promise<boolean> {
  const releaseId = item.release!.id
  const instanceId = item.instanceId ?? (await madeBefore(item, deps)) ?? (await deps.addToFolder(folderId, releaseId))
  if (opts.shouldStop?.()) return false
  await db.queue.update(item.id!, { instanceId })
  const target = { folderId, releaseId, instanceId }

  // the rest is best effort: the record is in the collection either way
  const problems = item.dropped?.length ? [item.dropped.join(', ')] : []
  const worked = (change: Promise<unknown>) =>
    change.then(
      () => true,
      (e: Error) => {
        problems.push(e.message)
        return false
      },
    )
  const saved: Record<number, string> = {}
  for (const [id, value] of Object.entries(item.fields ?? {})) {
    if (await worked(deps.setField(target, Number(id), value))) saved[Number(id)] = value
  }
  const rated = Boolean(item.rating) && (await worked(deps.setRating(target, item.rating!)))
  if (leavesWantlist(item, opts) && (await worked(deps.removeWant(releaseId)))) await db.wants.delete(releaseId)

  if (item.raw) await db.collection.put({ ...itemFromSearch(item.raw, instanceId, folderId), fields: saved })
  const copy = item.fill && (await db.collection.get(instanceId))
  if (copy) await db.collection.update(instanceId, { fields: { ...copy.fields, ...saved }, ...(rated && { rating: item.rating }) })
  if (item.barcode) await rememberBarcode(item.barcode, [releaseId])
  await db.queue.update(item.id!, {
    status: 'added',
    warning: problems.length
      ? `${item.fill ? 'Some' : 'Added, but some'} details didn’t save: ${sentences(problems.slice(0, 1))}`
      : undefined,
  })
  return true
}

// missing: releases added without a search result to build their collection entries from (CSV rows, and
// records picked on another device or someone's profile), to fetch from Discogs afterwards
export async function addReady(
  deps: AddDeps,
  opts: AddOpts,
): Promise<{ end: RunEnd; added: number; failed: number; missing: number[]; reason?: string }> {
  const items = await byAge('ready')
  const costs = items.map((i) => requestsFor(i, opts))
  let left = costs.reduce((a, b) => a + b, 0)
  const run = { added: 0, failed: 0, missing: [] as number[] }
  for (const [i, { id }] of items.entries()) {
    if (opts.shouldStop?.()) return { end: 'stopped', ...run }
    opts.onProgress?.(i, items.length, left)
    left -= costs[i]
    // as it is now: it may have been changed or taken off the batch since the run started
    const item = await db.queue.get(id!)
    if (item?.status !== 'ready') continue
    const startedAt = item.addStartedAt ?? Date.now()
    try {
      if (opts.claim && !(await opts.claim(item, startedAt))) continue
    } catch (e) {
      return { end: 'offline', ...run, reason: (e as Error).message }
    }
    // checked and marked in one go, so another tab can't start on it too
    const mine = await db.queue
      .where({ id: item.id! })
      .filter((q) => q.status === 'ready')
      .modify({ status: 'adding', addStartedAt: startedAt, addingBy: opts.claim ? deviceId() : undefined })
    if (!mine) continue
    try {
      if (!(await addOne(item, item.folderId ?? opts.folderId, deps, opts))) return { end: 'stopped', ...run }
      run.added++
      const releaseId = item.release!.id
      if (!item.raw && !item.fill && !run.missing.includes(releaseId)) run.missing.push(releaseId)
    } catch (e) {
      if (e instanceof OfflineError) {
        await db.queue.update(item.id!, { status: 'ready' })
        return { end: 'offline', ...run, reason: e.message }
      }
      // turned down, so there's no copy to look for on a retry
      const refused = e instanceof DiscogsError && e.status < 500
      await db.queue.update(item.id!, { status: 'failed', error: (e as Error).message, ...(refused && { addStartedAt: undefined }) })
      run.failed++
    }
  }
  opts.onProgress?.(items.length, items.length, 0)
  return { end: 'done', ...run }
}

// Records an add run cut short put in the collection without an entry here (see missing), to fetch once
// it's finished. since: when the run first started.
export async function addedWithoutEntry(since: number): Promise<number[]> {
  const added = (await db.queue.where('status').equals('added').toArray()).filter(
    (i) => !i.raw && !i.fill && i.instanceId && i.release && (i.addStartedAt ?? 0) >= since,
  )
  const here = new Set(
    await db.collection
      .where('instanceId')
      .anyOf(added.map((i) => i.instanceId!))
      .primaryKeys(),
  )
  return added.filter((i) => !here.has(i.instanceId!)).map((i) => i.release!.id)
}

// Turns the batch's shared details plus each record's own into field values.
// CSV rows already carry their own fields and are left alone.
export async function applyBatchDetails(shared: Metadata, matches: FieldMatch[], currency: string) {
  const ready = await db.queue
    .where('status')
    .equals('ready')
    .filter((i) => i.source !== 'csv')
    .toArray()
  for (const item of ready) {
    const plan = planFieldWrites(mergeMetadata(shared, item.meta), matches, { currency })
    await db.queue.update(item.id!, { fields: plan.writes, dropped: plan.dropped })
  }
}

// Retry: failed lookups go back to pending, failed adds back to ready
export async function retryFailed() {
  const failed = await db.queue.where('status').equals('failed').toArray()
  for (const f of failed) await db.queue.update(f.id!, { status: f.release ? 'ready' : 'pending', error: undefined })
}
