import { categoryOf, type Category } from '../../worker/categories'
import { quiet, setCapture, SPECS, SYNCED_SETTINGS, type Kind } from '../db/capture'
import { db, getSetting, setSetting, type OutboxEntry, type QueueItem } from '../db/db'
import { applyAccent } from './accent'
import { cloudApi, cloudEntry, CloudError, statusOf, type CloudApi, type Login, type Row } from './cloudApi'
import { showChoice } from './covers'
import { deviceName } from './deviceName'
import { dropKey, dropKeys, holdKey, keepLogin, newerLogins, passkeyKey, passwordKey, stretch } from './keptLogin'
import { askPasskey, createPasskey, secretOf } from './passkeys'
import { prefListeners, readPref, removePref, writePref } from './prefs'
import { LAYOUTS } from './statsLayout'
import { applyTheme } from './theme'
import { unsentPlays } from './unsent'

// Cloud sync: what you save in Platter follows you to every device. It's the first thing the Platter
// account does, which belongs to your Discogs user: the server confirms a Discogs login itself, and a
// passkey, a password, or a pairing code from a device that's already in are the other ways in. Each
// browser that gets in keeps a device key. Changes are noted as they happen (db/capture.ts),
// sent in batches, and other devices' changes come back by number (the server's seq) so each pull
// only carries what's new. The newest edit wins.

const SYNCED_PREFS = new Set(['platter.accent', 'platter.theme', 'platter.prices', 'platter.shuffle', ...LAYOUTS.map((l) => l.pref)])

// per device, so none of these sync
// left: sync was turned off on this device, so it doesn't join the account again by itself
export const CLOUD = { cursor: 'cloudCursor', syncedAt: 'cloudSyncedAt', left: 'cloudLeft', off: 'cloudOff' } as const

// ---- this device's key ----

// Kept with the preferences rather than the database, so signing out of Discogs doesn't sign this
// browser out of sync ("Delete everything" does). It's only used while the same Discogs account is in.
const KEY = 'platter.sync'
export type Device = { name: string; device: string }

function savedDevice(): Device | null {
  try {
    const d = JSON.parse(readPref(KEY) ?? 'null') as Device | null
    return d && typeof d.name === 'string' && typeof d.device === 'string' ? d : null
  } catch {
    return null
  }
}
const saveDevice = (d: Device | null) => (d ? writePref(KEY, JSON.stringify(d)) : removePref(KEY))
export const deviceFor = (username: string) => {
  const d = savedDevice()
  return d && d.name === username.toLowerCase() ? d : null
}

// The password, stretched here so the server never sees it and guessing it is slow. The name is the
// salt, so the same password makes a different proof for every account.
export async function proofFor(name: string, password: string): Promise<string> {
  const bits = await stretch(password, `platter-sync\n${name.toLowerCase()}`, 310_000)
  return [...bits].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- noting changes ----

let onChange = () => {}
// Something held back can go now (see pushAll)
export const nudge = () => onChange()
let applyingPrefs = false
// categories switched off on the Sync page: not noted, not sent
let off = new Set<Category>()

async function note(kind: Kind, keys: string[], at: number) {
  const wanted = keys.filter((key) => !off.has(categoryOf(kind, key)))
  if (!wanted.length) return
  await db.outbox.bulkPut(wanted.map((key) => ({ kind, key, at })))
  onChange()
}

const notePref = (key: string) => {
  if (!applyingPrefs && SYNCED_PREFS.has(key)) note('pref', [key], Date.now()).catch(() => {})
}

// Start or stop noting changes. onChanged runs after each one, to schedule a push.
export function capture(on: boolean, onChanged: () => void = () => {}) {
  onChange = onChanged
  setCapture(on ? (kind, keys, at) => void note(kind, keys, at).catch(() => {}) : null)
  if (on) prefListeners.add(notePref)
  else prefListeners.delete(notePref)
}

// ---- reading and writing rows ----

// Search results and the chosen one's raw data are the device's own working copy; the other device looks them up itself
function batchValue(q: QueueItem) {
  const { id: _id, candidates: _c, raw: _r, seq: _s, ...rest } = q
  return rest
}

// The table each kind is kept in. Keys are sent as text, so some go back to numbers.
const TABLE_OF = Object.fromEntries(Object.entries(SPECS).map(([table, spec]) => [spec.kind, { table, ...spec }]))
const tableOf = (kind: Kind) => db.table(TABLE_OF[kind].table)
const keyOf = (kind: Kind, key: string) => (TABLE_OF[kind].numeric ? Number(key) : key)

async function localValue(kind: Kind, key: string): Promise<unknown | undefined> {
  if (kind === 'pref') return readPref(key) ?? undefined
  if (kind === 'setting' && !SYNCED_SETTINGS.has(key)) return undefined
  if (kind === 'batch') {
    const q = await db.queue.where('uid').equals(key).first()
    return q && batchValue(q)
  }
  if (kind === 'play') {
    const p = await db.plays.where('uid').equals(key).first()
    if (!p) return undefined
    const { id: _id, ...rest } = p
    return rest
  }
  return tableOf(kind).get(keyOf(kind, key))
}

// Records still waiting on a "Which release is…?" pick that came without their search results
const needCandidates = new Set<number>()
export const takeNeedCandidates = () => {
  const ids = [...needCandidates]
  needCandidates.clear()
  return ids
}

async function applyRow(r: Row) {
  const v = r.value === null ? null : JSON.parse(r.value)
  switch (r.kind) {
    case 'play': {
      const local = await db.plays.where('uid').equals(r.key).first()
      if (v === null) {
        if (local) await db.plays.delete(local.id!)
      } else await db.plays.put({ ...v, uid: r.key, ...(local ? { id: local.id } : {}) })
      return
    }
    case 'batch': {
      const local = await db.queue.where('uid').equals(r.key).first()
      if (v === null) {
        if (local) await db.queue.delete(local.id!)
        return
      }
      const sameRelease = local && local.release?.id === v.release?.id
      const next: QueueItem = {
        ...v,
        uid: r.key,
        seq: r.seq,
        ...(local ? { id: local.id } : {}),
        ...(sameRelease ? { candidates: local.candidates, raw: local.raw } : {}),
      }
      const id = await db.queue.put(next)
      if (next.status === 'choose' && !next.candidates?.length && id !== undefined) needCandidates.add(id)
      return
    }
    case 'cover': {
      const instanceId = Number(r.key)
      const item = await db.collection.get(instanceId)
      if (v === null) {
        await db.covers.delete(instanceId)
        if (item?.originalCover) {
          await db.collection.update(instanceId, {
            cover: item.originalCover,
            thumb: item.originalThumb,
            originalCover: undefined,
            originalThumb: undefined,
          })
        }
      } else {
        await db.covers.put(v)
        await showChoice(v)
      }
      return
    }
    default:
      if (r.kind === 'setting' && !SYNCED_SETTINGS.has(r.key)) return
      return v === null ? tableOf(r.kind).delete(keyOf(r.kind, r.key)) : tableOf(r.kind).put(v)
  }
}

function applyPref(r: Row) {
  if (!SYNCED_PREFS.has(r.key)) return
  applyingPrefs = true
  try {
    if (r.value === null) removePref(r.key)
    else writePref(r.key, JSON.parse(r.value))
  } finally {
    applyingPrefs = false
  }
  if (r.key === 'platter.theme') applyTheme()
  if (r.key === 'platter.accent') applyAccent()
  LAYOUTS.find((l) => l.pref === r.key)?.reload()
  window.dispatchEvent(new Event('platter-prefs'))
}

const TABLES = [...Object.keys(SPECS), 'collection', 'outbox']

// Another device's changes. One not yet sent from here that's newer stays.
async function applyRows(rows: Row[]) {
  const prefs: Row[] = []
  await db.transaction('rw', TABLES, async (tx) => {
    quiet.add(tx.idbtrans)
    for (const r of rows) {
      const mine = await db.outbox.get([r.kind, r.key])
      if (mine && mine.at > r.updatedAt) continue
      if (mine) await db.outbox.delete([r.kind, r.key])
      if (r.kind === 'pref') prefs.push(r)
      else await applyRow(r)
    }
  })
  prefs.forEach(applyPref)
}

// ---- push and pull ----

async function pushAll(api: CloudApi) {
  for (;;) {
    // a play goes once Discogs has its count, or another device reloading first would drop it as one too many
    const held = await unsentPlays()
    const entries = await db.outbox
      .orderBy('at')
      .filter((e) => !(e.kind === 'play' && held.has(e.key)))
      .limit(200)
      .toArray()
    if (!entries.length) return
    const rows: Row[] = await Promise.all(
      entries.map(async (e) => {
        const v = await localValue(e.kind, e.key)
        return { kind: e.kind, key: e.key, value: v === undefined ? null : JSON.stringify(v), updatedAt: e.at }
      }),
    )
    const { seqs } = await api.push(rows)
    await db.transaction('rw', [db.outbox, db.queue], async (tx) => {
      quiet.add(tx.idbtrans)
      for (const [i, e] of entries.entries()) {
        // changed again while this was on its way: that change goes next time
        const now = await db.outbox.get([e.kind, e.key])
        if (now?.at === e.at) await db.outbox.delete([e.kind, e.key])
        if (e.kind === 'batch' && seqs[i] > 0) await db.queue.where('uid').equals(e.key).modify({ seq: seqs[i] })
      }
    })
  }
}

// Brings in what other devices changed, and follows the account's "What syncs" switches: a category
// switched back on gets everything here sent up again
async function pullAll(api: CloudApi) {
  let since = (await getSetting<number>(CLOUD.cursor)) ?? 0
  for (;;) {
    const r = await api.pull(since)
    await followOff(r.off)
    await applyRows(r.rows)
    since = r.seq
    await setSetting(CLOUD.cursor, since)
    if (!r.more) return
  }
}

async function followOff(next: Category[]) {
  const before = new Set((await getSetting<Category[]>(CLOUD.off)) ?? [])
  off = new Set(next)
  const backOn = [...before].filter((c) => !off.has(c))
  // anything waiting in a category that's now off isn't wanted
  const waiting = await db.outbox.toArray()
  const drop = waiting.filter((e) => off.has(categoryOf(e.kind, e.key)))
  if (drop.length) await db.outbox.bulkDelete(drop.map((e) => [e.kind, e.key] as [Kind, string]))
  await setSetting(CLOUD.off, next)
  if (backOn.length) await noteEverything(new Set(backOn))
}

// Everything already here, marked as old so anything the server has wins
async function noteEverything(only?: Set<Category>) {
  const want = (kind: Kind, key: string) => {
    const c = categoryOf(kind, key)
    return !off.has(c) && (!only || only.has(c))
  }
  const entries: OutboxEntry[] = []
  for (const [table, spec] of Object.entries(SPECS)) {
    for (const row of await db.table(table).toArray()) {
      const key = spec.key(row)
      if (key === undefined || key === null) continue
      if (spec.kind === 'setting' && !SYNCED_SETTINGS.has(String(key))) continue
      if (want(spec.kind, String(key))) entries.push({ kind: spec.kind, key: String(key), at: 1 })
    }
  }
  for (const key of SYNCED_PREFS) if (readPref(key) !== null && want('pref', key)) entries.push({ kind: 'pref', key, at: 1 })
  const waiting = new Set((await db.outbox.toArray()).map((e) => `${e.kind}:${e.key}`))
  await db.outbox.bulkPut(entries.filter((e) => !waiting.has(`${e.kind}:${e.key}`)))
}

// Everything the device knew about syncing, apart from what it synced
async function resetDevice() {
  saveDevice(null)
  off = new Set()
  await db.outbox.clear()
  await dropKeys()
  for (const key of [CLOUD.cursor, CLOUD.syncedAt, CLOUD.off]) await db.settings.delete(key)
}

// A device that just got in: the first round brings everything down, then sends up what only it had
async function firstRound(api: CloudApi) {
  await setSetting(CLOUD.cursor, 0)
  await pullAll(api)
  await noteEverything()
  await pushAll(api)
  await setSetting(CLOUD.syncedAt, Date.now())
}

// This browser is in. Its first sync brings everything down.
export async function enter(name: string, device: string) {
  saveDevice({ name: name.toLowerCase(), device })
  await db.settings.delete(CLOUD.left)
}

async function start(name: string, device: string) {
  await enter(name, device)
  try {
    await firstRound(cloudApi(device))
  } catch (e) {
    // still in; the next sync finishes the first round
    if (e instanceof CloudError && e.status === 401) await resetDevice()
    throw e
  }
}

// With the account's password
export async function signIn(username: string, password: string, discogsId: number, entry = cloudEntry()) {
  const { device } = await entry.signIn(discogsId, await proofFor(username, password))
  await start(username, device)
}

// With the Discogs login this browser already has, once the server has confirmed whose it is. Makes
// the account when asked; otherwise false when there isn't one.
export async function signInWithDiscogs(username: string, login: Login, create: boolean, entry = cloudEntry()): Promise<boolean> {
  const { device } = await entry.discogs(login, create)
  if (!device) return false
  await start(username, device)
  return true
}

export async function signInWithPasskey(username: string, discogsId: number, entry = cloudEntry()) {
  const { id, options } = await entry.passkeyOptions(discogsId)
  const { response } = await askPasskey(options)
  const { device } = await entry.passkeySignIn(discogsId, id, response)
  await start(username, device)
}

// login: the Discogs sign-in to keep, for a passkey that gets a new device in by itself. False when it was added
// but can't do that: this browser, or what holds the passkey, has no way to lock things with one.
export async function addPasskey(api: CloudApi, login?: Login): Promise<boolean> {
  const { id, options } = await api.passkeyOptions()
  const { response, secret, able } = await createPasskey(options)
  // a passkey made in the app works in the browser too, so it's named for the browser
  const passkey = await api.registerPasskey(id, response, deviceName(undefined, undefined, false))
  if (!login) return true
  if (!able) return false
  return keepWithPasskey(api, passkey.id, login, secret ?? undefined).catch(() => false)
}

// Lets a passkey on the account get a new device in by itself. False when it can't.
export async function keepWithPasskey(api: CloudApi, id: string, login: Login, known?: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const secret = known ?? (await secretOf(id))
  if (!secret) return false
  const { kept, key } = await keepLogin(await passkeyKey(secret), login)
  await api.keepWithPasskey(id, kept)
  await holdKey(kept.id, key, login, id)
  return true
}

// Turned on for a passkey that has no way to lock things, or a browser that can't ask it to
export class CantAlone extends Error {}

export async function stopKeepingWithPasskey(api: CloudApi, id: string) {
  await api.keepWithPasskey(id, null)
  await dropKey(id)
}

// With a code from a device that's already in. The code has to be for the Discogs account signed in here.
export async function joinWithCode(username: string, code: string, entry = cloudEntry()) {
  const { device, name } = await entry.join(code)
  if (name !== username.toLowerCase()) {
    await cloudApi(device)
      .leave()
      .catch(() => {})
    throw new CloudError(403, `That code is for ${name}, not ${username}.`)
  }
  await start(username, device)
}

const lockWith = async (username: string, password: string, login: Login) => keepLogin(await passwordKey(username, password), login)

// login: the Discogs sign-in to keep, for a password that gets a new device in by itself
export async function changePassword(api: CloudApi, username: string, password: string, login?: Login) {
  const [proof, lock] = await Promise.all([proofFor(username, password), login && lockWith(username, password, login)])
  await api.password(proof, lock?.kept)
  if (login && lock) await holdKey(lock.kept.id, lock.key, login)
  else await dropKey()
}

// The same for the password there already is, which has to be the right one
export async function keepWithPassword(api: CloudApi, username: string, password: string, login: Login) {
  const [proof, { kept, key }] = await Promise.all([proofFor(username, password), lockWith(username, password, login)])
  await api.keepWithPassword(kept, proof)
  await holdKey(kept.id, key, login)
}

export async function stopKeepingWithPassword(api: CloudApi) {
  await api.keepWithPassword(null)
  await dropKey()
}

// Logged in to Discogs again: what the account keeps is replaced with the newer sign-in, for each key this device has
export async function refreshLogin(api: CloudApi, login: Login) {
  for (const next of await newerLogins(login)) {
    try {
      await api.replaceLogin(next.id, next.login, next.passkey)
      await next.sent()
    } catch (e) {
      // the password was changed on another device, or the passkey removed, so this key is no use anymore
      if (statusOf(e) === 409) await dropKey(next.passkey)
    }
  }
}

export async function setWhatSyncs(api: CloudApi, next: Category[]) {
  const { off: saved } = await api.setOff(next)
  await followOff(saved)
}

// This device stops syncing; the account and the other devices carry on
export async function leave(api: CloudApi) {
  await api.leave().catch(() => {})
  await resetDevice()
  await setSetting(CLOUD.left, true)
}

// Signing out of Discogs on a device that syncs: anything not sent yet goes first (this throws if it
// can't), then the device leaves sync, so its key isn't left behind in a browser that's been signed out of
export async function signOutOfSync(api: CloudApi) {
  await pushAll(api)
  await api.leave().catch(() => {})
  await resetDevice()
}

// The whole account, from every device
export async function forgetAccount(api: CloudApi) {
  await api.forget()
  await resetDevice()
}

// 'gone' when the device was signed out elsewhere (or the account deleted): it stops here too
export async function syncNow(api: CloudApi): Promise<'ok' | 'gone'> {
  off = new Set((await getSetting<Category[]>(CLOUD.off)) ?? [])
  try {
    // never finished a first round: do it now, so everything here goes up
    if (!(await getSetting<number | null>(CLOUD.syncedAt))) await firstRound(api)
    else {
      await pushAll(api)
      await pullAll(api)
      await setSetting(CLOUD.syncedAt, Date.now())
    }
    return 'ok'
  } catch (e) {
    if (e instanceof CloudError && e.status === 401) {
      // signed out from another device (or the account deleted): it stays out until someone signs in here
      await resetDevice()
      await setSetting(CLOUD.left, true)
      return 'gone'
    }
    throw e
  }
}

// Before adding a batch record to Discogs: mark it as this device's on the server, unless another
// device changed it first (most likely by starting to add it). A server that can't be reached
// doesn't stop the add. One that's had too many requests is asked again, since its limit is by the
// minute, and any other refusal ends the run.
export async function claimBatch(
  api: CloudApi,
  item: QueueItem,
  by: string,
  startedAt: number,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  tries = 4,
): Promise<boolean> {
  if (!item.uid || off.has('batch')) return true
  const value = { ...batchValue(item), status: 'adding', addingBy: by, addStartedAt: startedAt }
  try {
    const { seqs } = await api.push([
      { kind: 'batch', key: item.uid, value: JSON.stringify(value), updatedAt: Date.now(), ifSeq: item.seq ?? 0 },
    ])
    if (seqs[0] > 0) {
      await db.transaction('rw', db.queue, async (tx) => {
        quiet.add(tx.idbtrans)
        await db.queue.update(item.id!, { seq: seqs[0] })
      })
      return true
    }
    return false
  } catch (e) {
    if (!(e instanceof CloudError) || e.status === 0 || e.status >= 500) return true
    if (e.status !== 429 || tries <= 1) throw new CloudError(e.status, 'Couldn’t check this batch with your other devices.')
    await sleep(20_000)
    return claimBatch(api, item, by, startedAt, sleep, tries - 1)
  }
}
