// The Platter account: one per Discogs user, found by the Discogs user ID the server confirmed
// itself (confirm.ts). Logging in with Discogs is always a way in; passkeys, a password, and pairing
// codes are the others.

import type { Identity } from './confirm'
import { newId } from './crypto'
import { newDevice, UNSAID, type About } from './devices'
import { forgetHousehold } from './household'
import { readJson, SyncError, type DB } from './shared'

export type Account = {
  id: string
  name: string
  discogsId: number | null
  password: boolean
  alone: boolean // the password gets a new device in without a Discogs login
  passkeys: number
  admin: boolean
  badges: string[]
}

type AccountRow = {
  id: string
  name: string
  discogs_id: number | null
  proof: string | null
  alone: number
  admin: number
  badges: string
  passkeys: number
}

const SELECT =
  'SELECT a.id, a.name, a.discogs_id, a.proof, a.kept_login IS NOT NULL AS alone, a.admin, a.badges, (SELECT COUNT(*) FROM passkeys p WHERE p.account = a.id) AS passkeys FROM accounts a'

// The badge ids an account keeps, as a JSON list
export const readBadges = (stored: string) =>
  readJson(stored, (x) => (Array.isArray(x) ? x.filter((b): b is string => typeof b === 'string') : []), [])

function account(r: AccountRow): Account {
  return {
    id: r.id,
    name: r.name,
    discogsId: r.discogs_id,
    password: r.proof !== null,
    alone: r.alone === 1,
    passkeys: r.passkeys,
    admin: r.admin === 1,
    badges: readBadges(r.badges),
  }
}

export function parseDiscogsId(x: unknown): number {
  if (!Number.isSafeInteger(x) || (x as number) <= 0) throw new SyncError(400, 'Bad Discogs ID')
  return x as number
}

export async function accountById(db: DB, id: string): Promise<Account | null> {
  const r = await db.prepare(`${SELECT} WHERE a.id = ?1`).bind(id).first<AccountRow>()
  return r && account(r)
}

export async function accountByDiscogs(db: DB, discogsId: number): Promise<Account | null> {
  const r = await db.prepare(`${SELECT} WHERE a.discogs_id = ?1`).bind(discogsId).first<AccountRow>()
  return r && account(r)
}

// Whether this Discogs user has an account, and which ways in it has besides Discogs, so the app
// only spends a confirmation when there's an account to join and can offer the right fallback
export async function waysIn(db: DB, discogsId: number): Promise<{ exists: boolean; password: boolean; passkeys: boolean }> {
  const a = await accountByDiscogs(db, discogsId)
  return { exists: Boolean(a), password: Boolean(a?.password), passkeys: Boolean(a?.passkeys) }
}

// After a confirmed Discogs login: lets this browser into the user's account, or makes one when
// asked. Keeps the name in step with Discogs, which allows renames.
export async function discogsSignIn(
  db: DB,
  who: Identity,
  create: boolean,
  now = Date.now(),
  about: About = UNSAID,
): Promise<{ device: string | null; created: boolean }> {
  const name = who.username.toLowerCase()
  const found = await accountByDiscogs(db, who.id)
  if (found) {
    if (found.name !== name) await db.prepare('UPDATE accounts SET name = ?2 WHERE id = ?1').bind(found.id, name).run()
    return { device: await newDevice(db, found.id, now, about), created: false }
  }
  if (!create) return { device: null, created: false }
  const id = newId()
  await db.prepare('INSERT INTO accounts (id, name, discogs_id, created_at) VALUES (?1, ?2, ?3, ?4)').bind(id, name, who.id, now).run()
  return { device: await newDevice(db, id, now, about), created: true }
}

// Only once the account has its Discogs user, which is then always a way back in
export async function removePassword(db: DB, accountId: string) {
  const r = await db
    .prepare('UPDATE accounts SET proof = NULL, kept_login = NULL WHERE id = ?1 AND discogs_id IS NOT NULL')
    .bind(accountId)
    .run()
  if (!r.meta.changes) throw new SyncError(409, 'Log in with Discogs here first')
}

// Everything kept for the account: its rows, devices, codes, passkeys, profile, follows both ways, place in
// a household, and the account itself
export async function forget(db: DB, account: string) {
  await forgetHousehold(db, account)
  await db.batch([
    db.prepare('DELETE FROM profile_rows WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM follows WHERE follower = ?1 OR followee = ?1').bind(account),
    db.prepare('DELETE FROM blocks WHERE blocker = ?1 OR blocked = ?1').bind(account),
    db.prepare('DELETE FROM profiles WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM rows WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM devices WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM pairings WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM passkeys WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM challenges WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM accounts WHERE id = ?1').bind(account),
  ])
}
