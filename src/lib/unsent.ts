import { DiscogsError, type DiscogsClient } from '../api/discogs/client'
import { addWant, editInstance, getOwnedInstances, rateInstance, removeWant, setFieldValue } from '../api/discogs/endpoints'
import { newUid } from '../db/capture'
import { db, type LibraryItem, type Unsent, type UnsentCopy, type WantItem } from '../db/db'
import { oneTabAtATime } from './lock'

// Changes show here right away and go to Discogs behind the scenes. Each one is saved on this device until
// Discogs has it, so closing the app or losing the connection only delays it. There's one per thing that
// can change, holding its latest value, so the last tap is always what Discogs ends up with.

export type CopyEdit = { rating?: number; folderId?: number; fields?: Record<number, string> }

const wantKey = (releaseId: number) => `want:${releaseId}`
export const copyKey = (instanceId: number, what: 'rating' | 'folder' | number) => `copy:${instanceId}:${what}`

// Tries 0 means Discogs can't have seen it yet, so going back to what's there leaves nothing to send
const nothingToSend = (was: Unsent | undefined, value: unknown, before: unknown) => !was?.tries && value === before

export async function editWant(item: WantItem, on: boolean) {
  await db.transaction('rw', db.wants, db.unsent, async () => {
    const key = wantKey(item.releaseId)
    const was = (await db.unsent.get(key)) as Extract<Unsent, { kind: 'want' }> | undefined
    const before = was?.before ?? Boolean(await db.wants.get(item.releaseId))
    if (on) await db.wants.put(item)
    else await db.wants.delete(item.releaseId)
    if (nothingToSend(was, on, before)) return db.unsent.delete(key)
    await db.unsent.put({
      ...{ key, kind: 'want', releaseId: item.releaseId, item, value: on, before },
      ...{ at: was?.at ?? Date.now(), rev: newUid(), tries: was?.tries ?? 0 },
    })
  })
}

// play: the uid of the play these values came from, which goes with them if Discogs says no
export async function editCopy(instanceId: number, edit: CopyEdit, play?: string) {
  await db.transaction('rw', db.collection, db.unsent, async () => {
    const item = await db.collection.get(instanceId)
    if (!item) return
    const { fields = {}, ...rest } = edit
    const changes: { what: 'rating' | 'folder' | number; value: string | number; old: string | number }[] = [
      ...(rest.rating === undefined ? [] : [{ what: 'rating' as const, value: rest.rating, old: item.rating }]),
      ...(rest.folderId === undefined ? [] : [{ what: 'folder' as const, value: rest.folderId, old: item.folderId }]),
      ...Object.entries(fields).map(([id, value]) => ({ what: Number(id), value, old: item.fields[Number(id)] ?? '' })),
    ]
    await db.collection.put({ ...item, ...rest, fields: { ...item.fields, ...fields } })
    for (const [i, { what, value, old }] of changes.entries()) {
      const key = copyKey(instanceId, what)
      const was = (await db.unsent.get(key)) as UnsentCopy | undefined
      const before = was ? was.before : old
      if (nothingToSend(was, value, before)) {
        await db.unsent.delete(key)
        continue
      }
      const plays = [...(was?.plays ?? []), ...(play ? [play] : [])]
      await db.unsent.put({
        ...{ key, kind: 'copy', instanceId, releaseId: item.releaseId, what, value, before },
        ...{ at: was?.at ?? Date.now() + i, rev: newUid(), tries: was?.tries ?? 0 },
        ...(plays.length && { plays }),
      })
    }
  })
}

const valueOf = (item: LibraryItem, what: UnsentCopy['what']) =>
  what === 'rating' ? item.rating : what === 'folder' ? item.folderId : (item.fields[what] ?? '')

function withValue(item: LibraryItem, what: UnsentCopy['what'], value: string | number): LibraryItem {
  if (what === 'rating') return { ...item, rating: value as number }
  if (what === 'folder') return { ...item, folderId: value as number }
  return { ...item, fields: { ...item.fields, [what]: value as string } }
}

// What a reload brought back, with the changes Discogs doesn't have yet
export function copiesWithUnsent(items: LibraryItem[], unsent: Unsent[]): LibraryItem[] {
  const byCopy = new Map<number, UnsentCopy[]>()
  for (const u of unsent) if (u.kind === 'copy') byCopy.set(u.instanceId, [...(byCopy.get(u.instanceId) ?? []), u])
  return items.map((i) => (byCopy.get(i.instanceId) ?? []).reduce((item, u) => withValue(item, u.what, u.value), i))
}

export function wantsWithUnsent(items: WantItem[], unsent: Unsent[]): WantItem[] {
  const out = new Map(items.map((w) => [w.releaseId, w]))
  for (const u of unsent) {
    if (u.kind !== 'want') continue
    if (!u.value) out.delete(u.releaseId)
    else if (!out.has(u.releaseId)) out.set(u.releaseId, u.item)
  }
  return [...out.values()]
}

// Where Discogs has a copy, which isn't the crate it shows in here while a move is on its way
export async function targetOf(item: LibraryItem) {
  const move = (await db.unsent.get(copyKey(item.instanceId, 'folder'))) as UnsentCopy | undefined
  return { folderId: (move?.before as number) ?? item.folderId, releaseId: item.releaseId, instanceId: item.instanceId }
}

// A copy removed from Discogs has nothing left to send
export const forgetCopy = (instanceId: number) => db.unsent.where('key').startsWith(`copy:${instanceId}:`).delete()

// Plays whose count isn't on Discogs yet. Other devices would take them for extras and drop them.
export async function unsentPlays(): Promise<Set<string>> {
  return new Set((await db.unsent.toArray()).flatMap((u) => (u.kind === 'copy' ? (u.plays ?? []) : [])))
}

// ---- sending ----

export type Sender = {
  client: DiscogsClient
  username: string
  still: () => boolean // false once signed out, when nothing more may be saved
  refused: (change: Unsent, title: string | undefined, message: string) => void
  done: (left: boolean) => void // left: some are still waiting
}

let sender: Sender | null = null
export const setSender = (s: Sender | null) => {
  sender = s
}

let going: Promise<boolean> | null = null
let next: Promise<boolean> | null = null

// Sends whatever is waiting. Resolves to whether Discogs has everything now.
export function sendUnsent(): Promise<boolean> {
  if (!going) return (going = run().finally(() => (going = null)))
  // one more after this one, for anything it was too late for
  return (next ??= going
    .catch(() => {})
    .then(() => {
      next = null
      return sendUnsent()
    }))
}

// Sends an edit and resolves to whether it stuck: false if Discogs said no and it was put back
export async function copySaved(instanceId: number, { fields = {}, ...rest }: CopyEdit): Promise<boolean> {
  await sendUnsent()
  const item = await db.collection.get(instanceId)
  return (
    item !== undefined &&
    (rest.rating === undefined || item.rating === rest.rating) &&
    (rest.folderId === undefined || item.folderId === rest.folderId) &&
    Object.entries(fields).every(([id, v]) => (item.fields[Number(id)] ?? '') === v)
  )
}

// how long to wait for another tab that's sending. Sending the same value twice does no harm.
const TAB_WAIT = 10_000

async function run(): Promise<boolean> {
  const s = sender
  if (!(await db.unsent.count())) {
    s?.done(false)
    return true
  }
  if (!s) return false
  const sent = navigator.onLine === false ? false : await oneTabAtATime('platter-unsent', () => sendAll(s), TAB_WAIT)
  if (s.still()) s.done(!sent)
  return sent
}

const TRIES = 3 // runs that end in a Discogs error before a change is given up on

async function sendAll(s: Sender): Promise<boolean> {
  const failed = new Set<string>()
  for (;;) {
    if (!s.still()) return false
    const change = await take(failed)
    if (!change) return !failed.size
    try {
      if (change.kind === 'want') await sendWant(s, change)
      else await sendCopy(s, change)
    } catch (e) {
      const status = e instanceof DiscogsError ? e.status : 0
      // no answer, or not accepting the sign-in: the rest would only get the same
      if (!status || status === 401 || status === 429) return false
      if (!s.still()) return false
      if (status >= 500 && change.tries < TRIES) {
        failed.add(change.key)
        continue
      }
      const title = await putBack(change)
      if (title !== null) s.refused(change, title, (e as Error).message)
      continue
    }
    if (!s.still()) return false
    await finish(change)
  }
}

// The oldest change, marked as tried before it goes: from then on Discogs may have it
const take = (skip: Set<string>) =>
  db.transaction('rw', db.unsent, async () => {
    const change = (await db.unsent.orderBy('at').toArray()).find((u) => !skip.has(u.key))
    if (!change) return undefined
    const tried = { ...change, tries: change.tries + 1 }
    await db.unsent.put(tried)
    return tried
  })

async function sendWant({ client, username }: Sender, change: Extract<Unsent, { kind: 'want' }>) {
  if (change.value) return addWant(client, username, change.releaseId)
  return removeWant(client, username, change.releaseId).catch((e) => {
    if (!(e instanceof DiscogsError && e.status === 404)) throw e // it's off the list already
  })
}

async function sendCopy({ client, username, still }: Sender, change: UnsentCopy) {
  const item = await db.collection.get(change.instanceId)
  if (!item) return
  const target = await targetOf(item)
  const live = async () =>
    (await getOwnedInstances(client, username, change.releaseId)).releases.find((r) => r.instance_id === change.instanceId)
  const send = (folderId: number) =>
    typeof change.what === 'number'
      ? setFieldValue(client, username, { ...target, folderId }, change.what, change.value as string)
      : change.what === 'rating'
        ? rateInstance(client, username, { ...target, folderId }, change.value as number)
        : editInstance(client, username, { ...target, folderId }, { folder_id: change.value as number })

  // a play that waited a while: it may have been played on another device since, so it's added to that count
  if (change.plays?.length && change.tries === 1 && Date.now() - change.at > 60_000 && /^\d+$/.test(String(change.value))) {
    const now = Number((await live())?.notes?.find((n) => n.field_id === change.what)?.value) || 0
    const added = Number(change.value) - (Number(change.before) || 0)
    if (now !== (Number(change.before) || 0) && still()) await recount(change, now, now + added)
  }
  try {
    await send(target.folderId)
  } catch (e) {
    if (!(e instanceof DiscogsError && e.status === 404)) throw e
    // moved to another crate somewhere else, or gone
    const folderId = (await live())?.folder_id
    if (folderId === undefined) throw new DiscogsError(404, 'It isn’t in your collection anymore.')
    if (folderId === target.folderId) throw e
    if (!still()) return
    await movedTo(change.instanceId, folderId)
    if (change.what !== 'folder' || change.value !== folderId) await send(folderId)
  }
}

const recount = (change: UnsentCopy, before: number, value: number) =>
  db.transaction('rw', db.collection, db.unsent, async () => {
    const now = (await db.unsent.get(change.key)) as UnsentCopy | undefined
    if (now?.rev !== change.rev) return
    Object.assign(change, { before: String(before), value: String(value) })
    await db.unsent.put(change)
    const item = await db.collection.get(change.instanceId)
    if (item) await db.collection.put(withValue(item, change.what, change.value))
  })

const movedTo = (instanceId: number, folderId: number) =>
  db.transaction('rw', db.collection, db.unsent, async () => {
    if (!(await db.unsent.update(copyKey(instanceId, 'folder'), { before: folderId }))) await db.collection.update(instanceId, { folderId })
  })

// Discogs has it. If it was changed again meanwhile, that goes next.
const finish = (change: Unsent) =>
  db.transaction('rw', db.unsent, async () => {
    const now = await db.unsent.get(change.key)
    const plays = change.kind === 'copy' ? (change.plays ?? []) : []
    if (now?.rev === change.rev || now?.value === change.value) await db.unsent.delete(change.key)
    else if (now) await db.unsent.put({ ...now, before: change.value, tries: 0 } as Unsent)
    // these plays count now, whatever happens to the rest of their values
    if (change.kind === 'copy' && plays.length) {
      for (const u of await copyChanges(change.instanceId))
        if (u.plays?.length) await db.unsent.put({ ...u, plays: u.plays.filter((p) => !plays.includes(p)) } as Unsent)
    }
  })

const copyChanges = async (instanceId: number) => (await db.unsent.where('key').startsWith(`copy:${instanceId}:`).toArray()) as UnsentCopy[]

// Discogs said no: back to what it was, along with the play it came from. Returns the record's title, or
// null when it was changed or removed meanwhile, so there's nothing to put back.
const putBack = (change: Unsent) =>
  db.transaction('rw', [db.collection, db.wants, db.plays, db.unsent], async () => {
    if ((await db.unsent.get(change.key))?.rev !== change.rev) return null
    await db.unsent.delete(change.key)
    if (change.kind === 'want') {
      if (change.before) await db.wants.put(change.item)
      else await db.wants.delete(change.releaseId)
      return change.item.title
    }
    const plays = change.plays ?? []
    const undone = [change, ...(await copyChanges(change.instanceId)).filter((u) => u.plays?.some((p) => plays.includes(p)))]
    let item = await db.collection.get(change.instanceId)
    for (const u of undone) {
      await db.unsent.delete(u.key)
      if (item && valueOf(item, u.what) === u.value) item = withValue(item, u.what, u.before)
    }
    if (item) await db.collection.put(item)
    if (plays.length) await db.plays.where('uid').anyOf(plays).delete()
    return item?.title
  })
