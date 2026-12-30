// Gift reservations: a visitor to a profile marks a record on its wantlist as one they're getting, so nobody
// else gets the same one. The owner is never told. What's reserved is only ever sent to visitors, and to the
// owner when they ask to see it (reserved below), so nothing else the owner reads may mention it.
//
// A reservation lasts until its time is up or the visitor takes it back. It's only hidden while the profile is
// Private, the wantlist or the setting is off, or the record is off the wantlist, so putting any of those back
// doesn't lose it.

import { shown } from './profile'
import { count, parseId, SyncError, type DB } from './shared'
import { visitorIn } from './visitor'

const LASTS = 90 * 24 * 60 * 60_000
const MOST = 20 // for one visitor on one profile

// taken: by someone else. gone: the visitor's own that aren't on the wantlist anymore.
export type Gifts = { taken: number[]; mine: { release: number; until: number }[]; gone: number[] }

async function wantlist(db: DB, username: unknown, viewer: string | null) {
  const found = await shown(db, username, 'wantlist', viewer)
  if (!found.gifts || viewer === found.id) throw new SyncError(404, 'Nothing to show')
  return found.id
}

function parseRelease(x: unknown): number {
  if (!Number.isSafeInteger(x) || (x as number) <= 0) throw new SyncError(400, 'Bad release')
  return x as number
}

async function read(db: DB, account: string, visitor: string, now: number): Promise<Gifts> {
  const { results } = await db
    .prepare('SELECT release_id, visitor, expires_at FROM gifts WHERE account = ?1 AND expires_at > ?2')
    .bind(account, now)
    .all<{ release_id: number; visitor: string; expires_at: number }>()
  const mine = results.filter((r) => r.visitor === visitor).map((r) => ({ release: r.release_id, until: r.expires_at }))
  return {
    taken: results.filter((r) => r.visitor !== visitor).map((r) => r.release_id),
    mine,
    gone: mine.length
      ? await missing(
          db,
          account,
          mine.map((m) => m.release),
        )
      : [],
  }
}

// Which of these aren't on the wantlist. A row's key ends in its release ID (keyOf in src/lib/profile.ts).
async function missing(db: DB, account: string, releases: number[]): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT CAST(substr(key, 15) AS INTEGER) AS id FROM profile_rows
       WHERE account = ?1 AND kind = 'want' AND CAST(substr(key, 15) AS INTEGER) IN (${releases.map((_, i) => `?${i + 2}`).join(', ')})`,
    )
    .bind(account, ...releases)
    .all<{ id: number }>()
  const there = new Set(results.map((r) => r.id))
  return releases.filter((r) => !there.has(r))
}

export async function gifts(db: DB, username: unknown, token: unknown, viewer: string | null = null, now = Date.now()): Promise<Gifts> {
  const account = await wantlist(db, username, viewer)
  return read(db, account, await visitorIn(account, token), now)
}

// Goes by the record's row, so only what's on the wantlist can be reserved
export async function reserve(
  db: DB,
  username: unknown,
  key: unknown,
  token: unknown,
  viewer: string | null = null,
  now = Date.now(),
): Promise<Gifts> {
  const account = await wantlist(db, username, viewer)
  const visitor = await visitorIn(account, token)
  const row = await db
    .prepare("SELECT key FROM profile_rows WHERE account = ?1 AND kind = 'want' AND key = ?2")
    .bind(account, parseId(key, 'record', 200))
    .first<{ key: string }>()
  if (!row) throw new SyncError(404, 'Not on the wantlist')
  if (
    (await count(db, 'SELECT COUNT(*) AS n FROM gifts WHERE account = ?1 AND visitor = ?2 AND expires_at > ?3', account, visitor, now)) >=
    MOST
  ) {
    throw new SyncError(422, 'Too many reserved')
  }
  const { meta } = await db
    .prepare(
      `INSERT INTO gifts (account, release_id, visitor, expires_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (account, release_id) DO UPDATE SET visitor = excluded.visitor, expires_at = excluded.expires_at
       WHERE gifts.visitor = excluded.visitor OR gifts.expires_at <= ?5`,
    )
    .bind(account, parseRelease(Number(row.key.slice(14))), visitor, now + LASTS, now)
    .run()
  if (!meta.changes) throw new SyncError(409, 'Someone else has it')
  return read(db, account, visitor, now)
}

export async function takeBack(
  db: DB,
  username: unknown,
  release: unknown,
  token: unknown,
  viewer: string | null = null,
  now = Date.now(),
): Promise<Gifts> {
  const account = await wantlist(db, username, viewer)
  const visitor = await visitorIn(account, token)
  await db
    .prepare('DELETE FROM gifts WHERE account = ?1 AND release_id = ?2 AND visitor = ?3')
    .bind(account, parseRelease(release), visitor)
    .run()
  return read(db, account, visitor, now)
}

// ---- for the owner, only when they ask ----

export async function reserved(db: DB, account: string, now = Date.now()): Promise<{ releases: number[] }> {
  const { results } = await db
    .prepare('SELECT release_id FROM gifts WHERE account = ?1 AND expires_at > ?2')
    .bind(account, now)
    .all<{ release_id: number }>()
  return { releases: results.map((r) => r.release_id) }
}

// All of them, or only one, for when whoever reserved it can't take it back (a new phone, or a cleared browser)
export async function clearReserved(db: DB, account: string, release?: unknown) {
  const one = release === undefined ? null : parseRelease(release)
  await db.prepare('DELETE FROM gifts WHERE account = ?1 AND (?2 IS NULL OR release_id = ?2)').bind(account, one).run()
}
