import type { Badge, BadgeColor, BadgeIcon, BadgeLook } from '../../worker/badges'
import { categoryOf, type Category } from '../../worker/categories'
import type { DeviceInfo } from '../../worker/account'
import type { Member } from '../../worker/admin'
import type { Login } from '../../worker/confirm'
import type { Person } from '../../worker/follow'
import type { HouseholdRow, HouseholdState, HouseholdStylus, Sharing, StylusDays, StylusSet } from '../../worker/household'
import type { PasskeyInfo } from '../../worker/passkeys'
import type { KeptLogin } from '../../worker/keptLogin'
import type { About, Found, ProfileHead, ProfileRow, Sections, Section, Who } from '../../worker/profile'
import { quiet, setCapture, SPECS, SYNCED_SETTINGS, type Kind } from '../db/capture'
import { db, getSetting, setSetting, type OutboxEntry, type QueueItem } from '../db/db'
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser'
import { applyAccent } from './accent'
import { showChoice } from './covers'
import { deviceKind, deviceName } from './deviceName'
import { dropKey, dropKeys, holdKey, keepLogin, newerLogins, passkeyKey, passwordKey, stretch } from './keptLogin'
import { createPasskey, secretOf, askPasskey } from './passkeys'
import { prefListeners, readPref, removePref, writePref } from './prefs'
import { LAYOUTS } from './statsLayout'
import { applyTheme } from './theme'
import { noteRecords } from './seenRecords'
import { unsentPlays } from './unsent'

export type { DeviceInfo } from '../../worker/account'
export type { Member } from '../../worker/admin'
export type { Login } from '../../worker/confirm'
export type { Person } from '../../worker/follow'
export type { HouseholdRow, HouseholdState, HouseholdStylus, Housemate, Sharing, StylusDays, StylusSet } from '../../worker/household'
export type { PasskeyInfo } from '../../worker/passkeys'
export type { About, Found, Pinned, ProfileHead, ProfileRow, SetupSlot } from '../../worker/profile'
export type { Badge } from '../../worker/badges'

// Cloud sync: what you save in Platter follows you to every device. It's the first thing the Platter
// account does, which belongs to your Discogs user: the server confirms a Discogs login itself, and a
// passkey, a password, or a pairing code from a device that's already in are the other ways in. Each
// browser that gets in keeps a device key. Changes are noted as they happen (db/capture.ts),
// sent in batches, and other devices' changes come back by number (the server's seq) so each pull
// only carries what's new. The newest edit wins.

const SYNCED_PREFS = new Set(['platter.accent', 'platter.theme', 'platter.prices', ...LAYOUTS.map((l) => l.pref)])

// per device, so none of these sync
// left: sync was turned off on this device, so it doesn't join the account again by itself
export const CLOUD = { cursor: 'cloudCursor', syncedAt: 'cloudSyncedAt', left: 'cloudLeft', off: 'cloudOff' } as const

export type Row = { kind: Kind; key: string; value: string | null; updatedAt: number; deleted?: boolean; ifSeq?: number; seq?: number }
type PullResult = { rows: Row[]; seq: number; more: boolean; off: Category[] }

export class CloudError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

// What it means when Platter's server turns something down, or can't be reached. Where a refusal means
// something more particular, the screen says that instead.
function reasonFor(status: number) {
  if (status === 0) return navigator.onLine === false ? 'You’re offline.' : 'Platter’s server isn’t answering right now.'
  if (status === 401) return 'This device isn’t signed in anymore.'
  if (status === 403) return 'Log in to Discogs again on this device first.'
  if (status === 404) return 'That isn’t there anymore.'
  if (status === 423) return 'Too many wrong passwords today. Log in with Discogs instead.'
  if (status === 410) return 'That took too long. Try again.'
  if (status === 429) return 'Too many tries. Wait a minute and try again.'
  if (status === 503) return 'Can’t check with Discogs right now. Try again in a minute.'
  return 'Something went wrong. Try again in a minute.'
}
export const statusOf = (e: unknown) => (e instanceof CloudError ? e.status : undefined)
export const whyNot = (e: unknown) => (e instanceof CloudError ? e.message : reasonFor(500))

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

// ---- talking to the server ----

// What pages show. When the server has had too many requests, these wait and ask again for up to a minute,
// so a page fills in by itself. Sync, the household, and publishing have their own next try.
const WAITS = new Set([
  'account',
  'devices',
  'passkeys',
  'follows',
  'feed',
  'admin-members',
  'admin-badges',
  'profile',
  'profile-rows',
  'profile-item',
  'profile-people',
])
const BUSY_WAIT = 15_000
const BUSY_TRIES = 4

async function call<T>(fetchFn: typeof fetch, path: string, body: object, tries = BUSY_TRIES): Promise<T> {
  let res: Response
  try {
    res = await fetchFn(`/api/sync/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      // a phone put away mid-request can leave it unanswered for good, with later ones waiting behind it
      signal: AbortSignal.timeout(path === 'household' ? 15_000 : 60_000),
    })
  } catch {
    throw new CloudError(0, reasonFor(0))
  }
  if (res.status === 429 && tries > 0 && WAITS.has(path)) {
    await new Promise((r) => setTimeout(r, BUSY_WAIT))
    return call(fetchFn, path, body, tries - 1)
  }
  if (!res.ok) throw new CloudError(res.status, reasonFor(res.status))
  return res.json() as Promise<T>
}

export type WaysIn = { exists: boolean; password: boolean; passkeys: boolean }
export type AccountInfo = {
  name: string
  discogsId: number | null
  password: boolean
  alone: boolean // the password works from the welcome screen too
  passkeys: number
  admin: boolean
  badges: string[]
  requests: number // waiting to follow you
  invites: number // to a household
}
type Challenge<T> = { id: string; options: T }
export type Follows = { followers: Person[]; following: Person[]; requests: Person[]; blocked: Person[] }
type Page = { rows: { key: string; value: string; updatedAt: number }[]; more: boolean }

// Reading profiles: anyone can, and someone signed in also says who they are, which a Followers
// profile and blocks need. cloudEntry() reads anonymously; cloudApi() as this device's account.
export type ProfileReader = {
  profile(username: string): Promise<ProfileHead>
  profileRows(username: string, section: Section, after?: string): Promise<Page>
  profileItem(username: string, key: string): Promise<{ key: string; value: string }>
  searchProfiles(q: string): Promise<{ found: Found[] }>
  // more: how many aren't named, since their own profiles can't be found
  profilePeople(username: string, list: 'followers' | 'following'): Promise<{ people: Person[]; more: number }>
}

// this browser, as the account's device list shows it
const thisDevice = () => ({ deviceName: deviceName(), deviceKind: deviceKind() })

type Call = <T>(path: string, body: object) => Promise<T>

// what a profile shows, kept for a visitor's record pages
const noted = <T>(data: T) => {
  noteRecords(data)
  return data
}

// A profile is read by anyone with the link, so signed out it goes through the same door as signing in
const readerFor = (c: Call): ProfileReader => ({
  profile: (username) => c<ProfileHead>('profile', { username }).then(noted),
  profileRows: (username, section, after) => c<Page>('profile-rows', { username, section, after }).then(noted),
  profileItem: (username, key) => c<{ key: string; value: string }>('profile-item', { username, key }).then(noted),
  searchProfiles: (q) => c('profile-search', { q }),
  profilePeople: (username, list) => c('profile-people', { username, list }),
})

// Getting in, before there's a device key
export const cloudEntry = (fetchFn: typeof fetch = (...a) => fetch(...a)) => {
  const c: Call = (path, body) => call(fetchFn, path, body)
  return {
    ...readerFor(c),
    // by name: accounts made before Discogs logins were confirmed
    exists: (name: string) => c<{ exists: boolean }>('exists', { name }).then((r) => r.exists),
    waysIn: (discogsId: number) => c<WaysIn>('exists', { discogsId }),
    discogs: (login: Login, create: boolean) =>
      c<{ device: string | null; created: boolean; name: string; discogsId: number }>('discogs', { login, create, ...thisDevice() }),
    signIn: (name: string, proof: string, discogsId?: number) =>
      c<{ device: string }>('signin', { name, proof, discogsId, ...thisDevice() }),
    // with no Discogs login here: the account's kept one comes back, locked with the password
    signInAlone: (name: string, proof: string) =>
      c<{ device: string; discogsId: number; login: KeptLogin }>('signin', { name, proof, alone: true, ...thisDevice() }),
    join: (code: string) => c<{ device: string; name: string }>('join', { code, ...thisDevice() }),
    // with no Discogs user, any passkey for this site will do, and the account's kept Discogs login comes back
    passkeyOptions: (discogsId?: number) => c<Challenge<PublicKeyCredentialRequestOptionsJSON>>('passkey-signin-options', { discogsId }),
    passkeySignIn: (discogsId: number | undefined, id: string, response: AuthenticationResponseJSON) =>
      c<{ device: string; name: string; discogsId: number; login: KeptLogin | null }>('passkey-signin', {
        discogsId,
        id,
        response,
        ...thisDevice(),
      }),
  }
}

export type CloudApi = ProfileReader & {
  pull(since: number): Promise<PullResult>
  push(rows: Row[]): Promise<{ seq: number; seqs: number[] }>
  pair(): Promise<{ code: string; expiresAt: number }>
  password(proof: string, login?: KeptLogin): Promise<unknown>
  keepWithPassword(login: KeptLogin | null, proof?: string): Promise<unknown>
  replaceLogin(id: string, login: string, passkey?: string): Promise<unknown>
  setOff(off: Category[]): Promise<{ off: Category[] }>
  leave(): Promise<unknown>
  forget(): Promise<unknown>
  account(): Promise<AccountInfo>
  link(login: Login): Promise<unknown>
  devices(): Promise<{ devices: DeviceInfo[] }>
  renameDevice(id: string, name: string): Promise<unknown>
  removeDevice(id: string): Promise<unknown>
  passkeyOptions(): Promise<Challenge<PublicKeyCredentialCreationOptionsJSON>>
  registerPasskey(id: string, response: RegistrationResponseJSON, name: string): Promise<PasskeyInfo>
  passkeys(): Promise<{ passkeys: PasskeyInfo[] }>
  renamePasskey(id: string, name: string): Promise<unknown>
  removePasskey(id: string): Promise<unknown>
  keepWithPasskey(id: string, login: KeptLogin | null): Promise<unknown>
  profileSettings(): Promise<
    {
      sections: Sections
      publishedAt: number | null
      who: Who
      hidden: boolean
      details?: string[]
    } & Partial<About>
  >
  setDetails(details: string[]): Promise<{ details: string[] }>
  setAbout(about: About): Promise<About>
  setSections(sections: Sections): Promise<{ sections: Sections }>
  setWho(who: Who): Promise<{ who: Who }>
  publishProfile(rows: ProfileRow[]): Promise<{ saved: number }>
  sweepProfile(section: Section, before: number): Promise<{ gone: number }>
  unpublishProfile(section: Section, keys: string[]): Promise<{ gone: number }>
  follow(username: string): Promise<{ status: 'pending' | 'accepted' }>
  unfollow(username: string): Promise<unknown>
  respondFollow(username: string, approve: boolean): Promise<unknown>
  removeFollower(username: string): Promise<unknown>
  block(username: string): Promise<unknown>
  unblock(username: string): Promise<unknown>
  follows(): Promise<Follows>
  feed(after?: string): Promise<{ items: { username: string; key: string; value: string }[]; more: boolean }>
  household(): Promise<HouseholdState>
  householdRows(username: string, after: number): Promise<{ rows: HouseholdRow[]; seq: number; more: boolean }>
  inviteHousemate(username: string): Promise<unknown>
  cancelInvite(username: string): Promise<unknown>
  respondHousehold(id: string, accept: boolean): Promise<unknown>
  leaveHousehold(): Promise<unknown>
  makeOwner(username: string): Promise<unknown>
  removeHousemate(username: string): Promise<unknown>
  setSharing(sharing: Sharing): Promise<Sharing>
  publishHousehold(rows: HouseholdRow[], picture?: string): Promise<{ saved: number }>
  householdStylus(): Promise<HouseholdStylus>
  saveStylus(change: { on?: boolean; days?: StylusDays; settings?: StylusSet }): Promise<unknown>
  members(): Promise<{ members: Member[] }>
  setBadge(member: string, badge: string, on: boolean): Promise<{ badges: string[] }>
  clearWaysIn(member: string): Promise<unknown>
  hideProfile(member: string, on: boolean): Promise<{ hidden: boolean }>
  clearAbout(member: string): Promise<unknown>
  badges(): Promise<{ badges: Badge[] }>
  createBadge(label: string, color: BadgeColor, icon: BadgeIcon): Promise<Badge>
  editBadge(id: string, changes: Partial<BadgeLook>): Promise<unknown>
  deleteBadge(id: string): Promise<unknown>
  moveBadge(id: string, by: -1 | 1): Promise<unknown>
  deleteMember(member: string): Promise<unknown>
}

export function cloudApi(device: string, fetchFn: typeof fetch = (...a) => fetch(...a)): CloudApi {
  const c = <T>(path: string, body: object = {}) => call<T>(fetchFn, path, { device, ...body })
  return {
    ...readerFor(c),
    pull: (since) => c('pull', { since }),
    push: (rows) => c('push', { rows }),
    pair: () => c('pair'),
    password: (proof, login) => c('password', { proof, login }),
    keepWithPassword: (login, proof) => c('password-login', { login, proof }),
    replaceLogin: (id, login, passkey) => c('login-replace', { id, login, passkey }),
    setOff: (off) => c('off', { off }),
    leave: () => c('leave'),
    forget: () => c('forget'),
    account: () => c('account', thisDevice()),
    link: (login) => c('link', { login }),
    devices: () => c('devices'),
    renameDevice: (id, name) => c('device-rename', { id, name }),
    removeDevice: (id) => c('device-remove', { id }),
    passkeyOptions: () => c('passkey-options'),
    registerPasskey: (id, response, name) => c('passkey-register', { id, response, name }),
    passkeys: () => c('passkeys'),
    renamePasskey: (id, name) => c('passkey-rename', { id, name }),
    removePasskey: (id) => c('passkey-remove', { id }),
    keepWithPasskey: (id, login) => c('passkey-login', { id, login }),
    profileSettings: () => c('profile-settings'),
    setSections: (sections) => c('profile-sections', { sections }),
    setWho: (who) => c('profile-who', { who }),
    setDetails: (details) => c('profile-details', { details }),
    setAbout: (about) => c('profile-about', { about }),
    publishProfile: (rows) => c('profile-publish', { rows }),
    sweepProfile: (section, before) => c('profile-sweep', { section, before }),
    unpublishProfile: (section, keys) => c('profile-unpublish', { section, keys }),
    follow: (username) => c('follow', { username }),
    unfollow: (username) => c('unfollow', { username }),
    respondFollow: (username, approve) => c('follow-respond', { username, approve }),
    removeFollower: (username) => c('follower-remove', { username }),
    block: (username) => c('block', { username }),
    unblock: (username) => c('unblock', { username }),
    follows: () => c('follows'),
    feed: (after) => c('feed', { after }),
    household: () => c('household'),
    householdRows: (username, after) => c('household-rows', { username, after }),
    inviteHousemate: (username) => c('household-invite', { username }),
    cancelInvite: (username) => c('household-cancel', { username }),
    respondHousehold: (id, accept) => c('household-respond', { id, accept }),
    leaveHousehold: () => c('household-leave'),
    removeHousemate: (username) => c('household-remove', { username }),
    makeOwner: (username) => c('household-owner', { username }),
    setSharing: (sharing) => c('household-sharing', { sharing }),
    publishHousehold: (rows, picture) => c('household-publish', { rows, picture }),
    householdStylus: () => c('household-stylus'),
    saveStylus: (change) => c('household-stylus-save', change),
    members: () => c('admin-members'),
    setBadge: (member, badge, on) => c('admin-badge', { member, badge, on }),
    clearWaysIn: (member) => c('admin-clear', { member }),
    hideProfile: (member, on) => c('admin-hide', { member, on }),
    clearAbout: (member) => c('admin-clear-about', { member }),
    badges: () => c('admin-badges'),
    createBadge: (label, color, icon) => c('admin-badge-create', { label, color, icon }),
    editBadge: (id, changes) => c('admin-badge-rename', { id, ...changes }),
    deleteBadge: (id) => c('admin-badge-delete', { id }),
    moveBadge: (id, by) => c('admin-badge-move', { id, by }),
    deleteMember: (member) => c('admin-delete', { member }),
  }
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

async function localValue(kind: Kind, key: string): Promise<unknown | undefined> {
  switch (kind) {
    case 'play': {
      const p = await db.plays.where('uid').equals(key).first()
      if (!p) return undefined
      const { id: _id, ...rest } = p
      return rest
    }
    case 'batch': {
      const q = await db.queue.where('uid').equals(key).first()
      return q && batchValue(q)
    }
    case 'value':
      return db.valueHistory.get(key)
    case 'cover':
      return db.covers.get(Number(key))
    case 'year':
      return db.masters.get(Number(key))
    case 'length':
      return db.lengths.get(Number(key))
    case 'barcode':
      return db.barcodes.get(key)
    case 'setting':
      return SYNCED_SETTINGS.has(key) ? db.settings.get(key) : undefined
    case 'pref':
      return readPref(key) ?? undefined
  }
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
    case 'value':
      return v === null ? db.valueHistory.delete(r.key) : db.valueHistory.put(v)
    case 'year':
      return v === null ? db.masters.delete(Number(r.key)) : db.masters.put(v)
    case 'length':
      return v === null ? db.lengths.delete(Number(r.key)) : db.lengths.put(v)
    case 'barcode':
      return v === null ? db.barcodes.delete(r.key) : db.barcodes.put(v)
    case 'setting':
      if (!SYNCED_SETTINGS.has(r.key)) return
      return v === null ? db.settings.delete(r.key) : db.settings.put(v)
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
export async function signIn(username: string, password: string, discogsId?: number, entry = cloudEntry()) {
  const { device } = await entry.signIn(username, await proofFor(username, password), discogsId)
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
