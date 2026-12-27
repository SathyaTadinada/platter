// For accounts with the admin flag, which is only ever set by hand with wrangler d1 execute

import { accountById } from './account'
import { isBadge } from './badges'
import type { Who } from './profile'
import { forget, SyncError, type DB } from './sync'

export type Member = {
  id: string
  name: string
  discogsId: number | null
  createdAt: number
  lastSeenAt: number | null
  devices: number
  passkeys: number
  password: boolean
  admin: boolean
  badges: string[]
  // private when they never set one up
  profile: Who
  about: boolean // they've written a bio or setup
  hidden: boolean
}

export async function requireAdmin(db: DB, account: string) {
  if (!(await accountById(db, account))?.admin) throw new SyncError(403, 'Not allowed')
}

export async function members(db: DB): Promise<Member[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.name, a.discogs_id, a.created_at, a.proof IS NOT NULL AS password, a.admin, a.badges,
         (SELECT COUNT(*) FROM devices d WHERE d.account = a.id) AS devices,
         (SELECT MAX(last_seen_at) FROM devices d WHERE d.account = a.id) AS last_seen_at,
         (SELECT COUNT(*) FROM passkeys p WHERE p.account = a.id) AS passkeys,
         pr.visibility, pr.hidden, (COALESCE(pr.bio, '') <> '' OR COALESCE(pr.setup, '{}') <> '{}' OR COALESCE(pr.links, '{}') <> '{}'
           OR COALESCE(pr.location, '') <> '' OR COALESCE(pr.pronouns, '') <> '' OR COALESCE(pr.pinned, '') <> '') AS about
       FROM accounts a LEFT JOIN profiles pr ON pr.account = a.id ORDER BY a.created_at`,
    )
    .all<{
      id: string
      name: string
      discogs_id: number | null
      created_at: number
      password: number
      admin: number
      badges: string
      devices: number
      last_seen_at: number | null
      passkeys: number
      visibility: Who | null
      hidden: number | null
      about: number
    }>()
  return results.map((r) => ({
    id: r.id,
    name: r.name,
    discogsId: r.discogs_id,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    devices: r.devices,
    passkeys: r.passkeys,
    password: r.password === 1,
    admin: r.admin === 1,
    badges: JSON.parse(r.badges),
    profile: r.visibility ?? 'private',
    hidden: r.hidden === 1,
    about: r.about === 1,
  }))
}

// Takes a profile down whoever it's for, until an admin puts it back. Its owner keeps what they
// published, and can still change who it's for, but nobody sees it meanwhile.
export async function setHidden(db: DB, member: unknown, on: unknown) {
  if (typeof on !== 'boolean') throw new SyncError(400, 'Bad setting')
  const id = parseMember(member)
  await db
    .prepare(
      `INSERT INTO profiles (account, hidden, visibility, created_at) VALUES (?1, ?2, 'private', ?3)
       ON CONFLICT (account) DO UPDATE SET hidden = excluded.hidden`,
    )
    .bind(id, on ? 1 : 0, Date.now())
    .run()
  return on
}

const parseMember = (x: unknown) => {
  if (typeof x !== 'string' || !x || x.length > 100) throw new SyncError(400, 'Bad member')
  return x
}

export async function setBadge(db: DB, member: unknown, badge: unknown, on: boolean) {
  if (!(await isBadge(db, badge))) throw new SyncError(400, 'Bad badge')
  const acc = await accountById(db, parseMember(member))
  if (!acc) throw new SyncError(404, 'No such member')
  const badges = on ? [...new Set([...acc.badges, badge])] : acc.badges.filter((b) => b !== badge)
  await db.prepare('UPDATE accounts SET badges = ?2 WHERE id = ?1').bind(acc.id, JSON.stringify(badges)).run()
  return badges
}

// Takes down what someone wrote on their profile, for when it shouldn't be there but the rest can stay
export async function clearAbout(db: DB, member: unknown) {
  await db
    .prepare("UPDATE profiles SET bio = '', setup = '{}', links = '{}', location = '', pronouns = '', pinned = '' WHERE account = ?1")
    .bind(parseMember(member))
    .run()
}

// The password, passkeys, codes, and every device. Logging in with Discogs still gets them back in,
// so an account that isn't tied to it keeps them.
export async function clearWaysIn(db: DB, member: unknown) {
  const id = parseMember(member)
  if (!(await accountById(db, id))?.discogsId) throw new SyncError(409, 'This account has no other way in')
  await db.batch([
    db.prepare('UPDATE accounts SET proof = NULL, kept_login = NULL WHERE id = ?1').bind(id),
    db.prepare('DELETE FROM passkeys WHERE account = ?1').bind(id),
    db.prepare('DELETE FROM pairings WHERE account = ?1').bind(id),
    db.prepare('DELETE FROM devices WHERE account = ?1').bind(id),
  ])
}

export async function deleteMember(db: DB, member: unknown) {
  await forget(db, parseMember(member))
}
