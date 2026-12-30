// What the app can ask of the Platter account, by the name after /api/sync/. Whatever an action gives
// back is sent as JSON.

import * as accounts from './account'
import * as admin from './admin'
import * as badges from './badges'
import type { Identity } from './confirm'
import { sha256 } from './crypto'
import * as devices from './devices'
import * as follows from './follow'
import * as gifts from './gifts'
import * as guests from './guests'
import * as household from './household'
import { replaceLogin } from './keptLogin'
import * as passkeys from './passkeys'
import * as passwords from './password'
import * as profiles from './profile'
import { parseCursor, parseName, SyncError, type DB, type SyncEnv } from './shared'
import * as sync from './sync'
import { clearExpired } from './visitor'

type Input = Record<string, unknown>
type Actions<Call> = Record<string, (call: Call) => Promise<unknown>>

// ---- profiles and Record Requests, open to anyone who has the link ----

// limitWrites: for whatever a visitor leaves behind, which gets fewer requests than reading
type Visit = { db: DB; input: Input; viewer: string | null; limitWrites: () => Promise<void> }

const orNotFound = async <T>(found: Promise<T | null>): Promise<T> => {
  const x = await found
  if (!x) throw new SyncError(404, 'Nothing to show')
  return x
}

export const PUBLIC: Actions<Visit> = {
  profile: ({ db, input, viewer }) => orNotFound(profiles.head(db, input.username, viewer)),
  'profile-rows': ({ db, input, viewer }) => profiles.rows(db, input.username, input.section, input.after, viewer),
  'profile-item': ({ db, input, viewer }) => orNotFound(profiles.item(db, input.username, input.key, viewer)),
  'profile-people': ({ db, input, viewer }) => profiles.people(db, input.username, input.list, viewer),
  'profile-search': ({ db, input, viewer }) => profiles.search(db, input.q, viewer),
  gifts: ({ db, input, viewer }) => gifts.gifts(db, input.username, input.visitor, viewer),
  'gift-reserve': async ({ db, input, viewer, limitWrites }) => {
    await limitWrites()
    return gifts.reserve(db, input.username, input.key, input.visitor, viewer)
  },
  'gift-take-back': async ({ db, input, viewer, limitWrites }) => {
    await limitWrites()
    return gifts.takeBack(db, input.username, input.release, input.visitor, viewer)
  },
  guest: ({ db, input }) => guests.records(db, input.code, input.visitor, input.page),
  'guest-state': ({ db, input }) => guests.state(db, input.code, input.visitor),
  'guest-ask': async ({ db, input, limitWrites }) => {
    await limitWrites()
    return guests.ask(db, input.code, input.visitor, input.record)
  },
  'guest-unask': async ({ db, input, limitWrites }) => {
    await limitWrites()
    return guests.unask(db, input.code, input.visitor, input.record)
  },
}

// ---- getting in ----

type Entry = {
  db: DB
  env: SyncEnv
  input: Input
  label: devices.DeviceLabel
  rp: () => passkeys.RelyingParty
  confirmed: (login: unknown) => Promise<Identity>
  limitTries: (who: string) => Promise<void> // so nobody can guess their way in however many addresses they use
}

const discogsUser = (input: Input) => (input.discogsId === undefined ? undefined : accounts.parseDiscogsId(input.discogsId))

export const ENTRY: Actions<Entry> = {
  exists: ({ db, input }) => accounts.waysIn(db, accounts.parseDiscogsId(input.discogsId)),
  join: ({ db, input, label }) => devices.usePairing(db, input.code, Date.now(), label),
  discogs: async ({ db, input, label, confirmed }) => {
    const who = await confirmed(input.login)
    const r = await accounts.discogsSignIn(db, who, input.create === true, Date.now(), label)
    return { ...r, name: who.username, discogsId: who.id }
  },
  signin: async ({ env, input, label, limitTries }) => {
    const discogsId = discogsUser(input)
    const who = discogsId === undefined ? { name: parseName(input.name) } : { discogsId }
    await limitTries('name' in who ? `name:${who.name}` : `discogs:${who.discogsId}`)
    return passwords.signIn(env, who, passwords.parseProof(input.proof), Date.now(), label)
  },
  'passkey-signin-options': ({ db, input, rp }) => passkeys.signInOptions(db, rp(), discogsUser(input)),
  'passkey-signin': async ({ env, input, label, rp, limitTries }) => {
    // with no Discogs user there's nothing to count by but the address, which already is
    const discogsId = discogsUser(input)
    if (discogsId) await limitTries(`discogs:${discogsId}`)
    return passkeys.signInWithPasskey(env, rp(), input.id, input.response, Date.now(), label)
  },
}

// ---- from a device that's in ----

type Call = Pick<Entry, 'db' | 'env' | 'input' | 'rp'> & { account: string; device: string }

export const SIGNED_IN: Actions<Call> = {
  // sync
  pull: ({ env, account, input }) => sync.pull(env, account, parseCursor(input.since)),
  push: ({ env, account, input }) => sync.push(env, account, sync.parseRows(input.rows)),
  off: async ({ db, account, input }) => ({ off: await sync.setOff(db, account, input.off) }),

  // the account and its ways in
  account: async ({ db, account }) => {
    const { id: _id, ...rest } = (await accounts.accountById(db, account))!
    return { ...rest, requests: await follows.waiting(db, account), invites: await household.invitesWaiting(db, account) }
  },
  pair: ({ db, account }) => devices.newPairing(db, account),
  password: ({ env, account, input }) => passwords.setPassword(env, account, passwords.parseProof(input.proof), input.login),
  'password-login': ({ env, account, input }) =>
    passwords.keepWithPassword(env, account, input.login, input.login ? passwords.parseProof(input.proof) : null),
  'login-replace': ({ env, account, input }) => replaceLogin(env, account, input.id, input.login, input.passkey),
  leave: ({ db, device }) => devices.leave(db, device),
  forget: ({ db, account }) => accounts.forget(db, account),
  devices: async ({ db, account, device }) => ({ devices: await devices.listDevices(db, account, await sha256(device)) }),
  'device-rename': ({ db, account, input }) => devices.renameDevice(db, account, input.id, input.name),
  'device-remove': ({ db, account, input }) => devices.removeDevice(db, account, input.id),
  passkeys: async ({ db, account }) => ({ passkeys: await passkeys.listPasskeys(db, account) }),
  'passkey-options': ({ db, account, rp }) => passkeys.registerOptions(db, account, rp()),
  'passkey-register': ({ db, account, input, rp }) =>
    passkeys.register(db, account, rp(), input.id, input.response, passkeys.parsePasskeyName(input.name)),
  'passkey-rename': ({ db, account, input }) => passkeys.renamePasskey(db, account, input.id, input.name),
  'passkey-remove': ({ db, account, input }) => passkeys.removePasskey(db, account, input.id),
  'passkey-login': ({ env, account, input }) => passkeys.keepWithPasskey(env, account, input.id, input.login),

  // your own profile
  'profile-settings': async ({ db, account }) => {
    await clearExpired(db)
    return profiles.settings(db, account)
  },
  'profile-sections': async ({ db, account, input }) => ({ sections: await profiles.setSections(db, account, input.sections) }),
  'profile-who': async ({ db, account, input }) => ({ who: await profiles.setWho(db, account, input.who) }),
  'profile-details': async ({ db, account, input }) => ({ details: await profiles.setDetails(db, account, input.details) }),
  'profile-gifts': async ({ db, account, input }) => ({ gifts: await profiles.setGifts(db, account, input.on) }),
  'gifts-reserved': ({ db, account }) => gifts.reserved(db, account),
  'gifts-clear': ({ db, account, input }) => gifts.clearReserved(db, account, input.release),
  'profile-about': ({ db, account, input }) => profiles.setAbout(db, account, input.about),
  'profile-publish': ({ db, account, input }) => profiles.publish(db, account, profiles.parseRows(input.rows)),
  'profile-sweep': ({ db, account, input }) => profiles.sweep(db, account, input.section, input.before),
  'profile-unpublish': ({ db, account, input }) => profiles.unpublish(db, account, input.section, input.keys),

  // Record Requests, opened on this device
  'guest-start': async ({ db, account, device }) => {
    await clearExpired(db)
    return guests.start(db, account, device)
  },
  'guest-records': ({ db, account, device, input }) =>
    guests.addRecords(db, account, device, input.page, input.records, input.last === true),
  'guest-requests': ({ db, account, device }) => guests.requests(db, account, device),
  'guest-answer': ({ db, account, device, input }) => guests.answer(db, account, device, input.record, input.state),
  'guest-end': ({ db, account, device }) => guests.end(db, account, device),
  'guest-code': ({ env, account }) => guests.printed(env, account),
  'guest-code-replace': ({ env, account }) => guests.replacePrinted(env, account),

  // following
  follow: ({ db, account, input }) => follows.follow(db, account, input.username),
  unfollow: ({ db, account, input }) => follows.unfollow(db, account, input.username),
  'follow-respond': ({ db, account, input }) => follows.respond(db, account, input.username, input.approve === true),
  'follower-remove': ({ db, account, input }) => follows.removeFollower(db, account, input.username),
  block: ({ db, account, input }) => follows.block(db, account, input.username),
  unblock: ({ db, account, input }) => follows.unblock(db, account, input.username),
  follows: ({ db, account }) => follows.lists(db, account),
  feed: ({ db, account, input }) => follows.feed(db, account, input.after),

  // the household
  household: ({ db, account }) => household.state(db, account),
  'household-rows': ({ db, account, input }) => household.rows(db, account, input.username, input.after),
  'household-invite': ({ db, account, input }) => household.invite(db, account, input.username),
  'household-cancel': ({ db, account, input }) => household.cancelInvite(db, account, input.username),
  'household-respond': ({ db, account, input }) => household.respond(db, account, input.id, input.accept === true),
  'household-leave': ({ db, account }) => household.leave(db, account),
  'household-remove': ({ db, account, input }) => household.remove(db, account, input.username),
  'household-owner': ({ db, account, input }) => household.makeOwner(db, account, input.username),
  'household-sharing': ({ db, account, input }) => household.setSharing(db, account, input.sharing),
  'household-publish': ({ db, account, input }) => household.publish(db, account, household.parseRows(input.rows), input.picture),
  'household-stylus': ({ db, account }) => household.stylus(db, account),
  'household-stylus-save': ({ db, account, input }) => household.saveStylus(db, account, input),
}

// ---- for admins ----

export const ADMIN: Actions<Pick<Call, 'db' | 'input'>> = {
  'admin-members': async ({ db }) => ({ members: await admin.members(db) }),
  'admin-badge': async ({ db, input }) => ({ badges: await admin.setBadge(db, input.member, input.badge, input.on === true) }),
  'admin-clear': ({ db, input }) => admin.clearWaysIn(db, input.member),
  'admin-clear-about': ({ db, input }) => admin.clearAbout(db, input.member),
  'admin-hide': async ({ db, input }) => ({ hidden: await admin.setHidden(db, input.member, input.on) }),
  'admin-delete': ({ db, input }) => admin.deleteMember(db, input.member),
  'admin-badges': async ({ db }) => ({ badges: await badges.listBadges(db) }),
  'admin-badge-create': ({ db, input }) => badges.createBadge(db, input.label, input.color, input.icon),
  'admin-badge-rename': ({ db, input }) => badges.editBadge(db, input.id, { label: input.label, color: input.color, icon: input.icon }),
  'admin-badge-delete': ({ db, input }) => badges.deleteBadge(db, input.id),
  'admin-badge-move': ({ db, input }) => badges.moveBadge(db, input.id, input.by),
}
