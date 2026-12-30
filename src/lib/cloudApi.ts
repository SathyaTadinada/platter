import type { GuestPage, GuestRecord, GuestState } from '../../worker/guests'
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser'
import type { About } from '../../worker/about'
import type { Member } from '../../worker/admin'
import type { Badge, BadgeColor, BadgeIcon, BadgeLook } from '../../worker/badges'
import type { Category } from '../../worker/categories'
import type { Login } from '../../worker/confirm'
import type { DeviceInfo } from '../../worker/devices'
import type { Person } from '../../worker/follow'
import type { Gifts } from '../../worker/gifts'
import type { HouseholdRow, HouseholdState, HouseholdStylus, Sharing, StylusDays, StylusSet } from '../../worker/household'
import type { KeptLogin } from '../../worker/keptLogin'
import type { PasskeyInfo } from '../../worker/passkeys'
import type { Found, ProfileHead, ProfileRow, Section, Sections, Who } from '../../worker/profile'
import type { Kind } from '../db/capture'
import { deviceKind, deviceName } from './deviceName'
import { noteRecords } from './seenRecords'
import { visitorToken } from './visitor'

export type { About, Pinned, SetupSlot } from '../../worker/about'
export type { Member } from '../../worker/admin'
export type { Badge } from '../../worker/badges'
export type { Login } from '../../worker/confirm'
export type { DeviceInfo } from '../../worker/devices'
export type { Person } from '../../worker/follow'
export type { Gifts } from '../../worker/gifts'
export type { HouseholdRow, HouseholdState, HouseholdStylus, Housemate, Sharing, StylusDays } from '../../worker/household'
export type { PasskeyInfo } from '../../worker/passkeys'
export type { Found, ProfileHead, ProfileRow } from '../../worker/profile'

// Everything the app asks Platter's own server for: the account and its sync, profiles, following, and
// the household. worker/actions.ts is the other end.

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

export type Row = { kind: Kind; key: string; value: string | null; updatedAt: number; deleted?: boolean; ifSeq?: number; seq?: number }
type PullResult = { rows: Row[]; seq: number; more: boolean; off: Category[] }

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
  'guest',
  'guest-code',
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

// What someone with a Record Requests link can do, going by its code
export type GuestReader = {
  guestRecords(code: string, page: number): Promise<GuestPage>
  guestState(code: string): Promise<GuestState>
  askGuest(code: string, record: number): Promise<GuestState>
  unaskGuest(code: string, record: number): Promise<GuestState>
}

// Reading profiles: anyone can, and someone signed in also says who they are, which a Followers
// profile and blocks need. cloudEntry() reads anonymously; cloudApi() as this device's account.
export type ProfileReader = GuestReader & {
  profile(username: string): Promise<ProfileHead>
  profileRows(username: string, section: Section, after?: string): Promise<Page>
  profileItem(username: string, key: string): Promise<{ key: string; value: string }>
  searchProfiles(q: string): Promise<{ found: Found[] }>
  // more: how many aren't named, since their own profiles can't be found
  profilePeople(username: string, list: 'followers' | 'following'): Promise<{ people: Person[]; more: number }>
  // what's reserved on a wantlist, and changing what this browser has
  gifts(username: string): Promise<Gifts>
  reserveGift(username: string, key: string): Promise<Gifts>
  takeBackGift(username: string, release: number): Promise<Gifts>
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
  gifts: (username) => c('gifts', { username, visitor: visitorToken() }),
  reserveGift: (username, key) => c('gift-reserve', { username, key, visitor: visitorToken() }),
  takeBackGift: (username, release) => c('gift-take-back', { username, release, visitor: visitorToken() }),
  guestRecords: (code, page) => c('guest', { code, page, visitor: visitorToken() }),
  guestState: (code) => c('guest-state', { code, visitor: visitorToken() }),
  askGuest: (code, record) => c('guest-ask', { code, record, visitor: visitorToken() }),
  unaskGuest: (code, record) => c('guest-unask', { code, record, visitor: visitorToken() }),
})

// Getting in, before there's a device key
export const cloudEntry = (fetchFn: typeof fetch = (...a) => fetch(...a)) => {
  const c: Call = (path, body) => call(fetchFn, path, body)
  return {
    ...readerFor(c),
    waysIn: (discogsId: number) => c<WaysIn>('exists', { discogsId }),
    discogs: (login: Login, create: boolean) =>
      c<{ device: string | null; created: boolean; name: string; discogsId: number }>('discogs', { login, create, ...thisDevice() }),
    signIn: (discogsId: number, proof: string) => c<{ device: string }>('signin', { discogsId, proof, ...thisDevice() }),
    // with no Discogs login here: the account's kept one comes back, locked with the password
    signInAlone: (name: string, proof: string) =>
      c<{ device: string; discogsId: number; login: KeptLogin }>('signin', { name, proof, ...thisDevice() }),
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
      gifts?: boolean
    } & Partial<About>
  >
  setDetails(details: string[]): Promise<{ details: string[] }>
  setAbout(about: About): Promise<About>
  setGifts(on: boolean): Promise<{ gifts: boolean }>
  reservedGifts(): Promise<{ releases: number[] }> // yours, which spoils them
  clearGifts(release?: number): Promise<unknown>
  // Record Requests, opened on this device
  startGuests(): Promise<{ code: string; until: number }>
  sendGuestRecords(page: number, records: GuestRecord[], last: boolean): Promise<unknown> // guests can come in after the last
  guestRequests(): Promise<{ until: number; waiting: number[] }>
  answerGuest(record: number, state: 'played' | 'dismissed'): Promise<unknown>
  endGuests(): Promise<unknown>
  guestCode(): Promise<{ code: string }> // the one to print, made the first time
  replaceGuestCode(): Promise<{ code: string }>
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
    account: () => c('account'),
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
    setGifts: (on) => c('profile-gifts', { on }),
    reservedGifts: () => c('gifts-reserved'),
    clearGifts: (release) => c('gifts-clear', { release }),
    startGuests: () => c('guest-start'),
    sendGuestRecords: (page, records, last) => c('guest-records', { page, records, last }),
    guestRequests: () => c('guest-requests'),
    answerGuest: (record, state) => c('guest-answer', { record, state }),
    endGuests: () => c('guest-end'),
    guestCode: () => c('guest-code'),
    replaceGuestCode: () => c('guest-code-replace'),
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
