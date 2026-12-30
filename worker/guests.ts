// Record Requests: someone opens a session on the device by their turntable, and whoever scans its code can look
// through their records and ask for one, without an account. The code is all it takes to get in, so only a
// fingerprint of it is stored, like a device's key. A session ends when it's closed or its time is up. There can
// also be a printed code, which stays the same and gets into whichever session is on.

import { newId, seal, sha256, unseal } from './crypto'
import { count, oneOf, parseCursor, SyncError, type DB, type SyncEnv } from './shared'
import { visitorIn } from './visitor'

const LASTS = 4 * 60 * 60_000 // an evening
export const PAGE = 250 // records in one row
const MAX_PAGES = 60
const MAX_PAGE = 250_000 // characters
const WAITING = 3 // for one guest at a time
const EACH = 20 // for one guest in all
const ALL_WAITING = 50
const ALL = 300

export type AskState = 'waiting' | 'played' | 'dismissed'
export type GuestRecord = { id: number; title: string; artist: string; year?: number; format?: string; cover?: string }
export type Asked = { record: number; state: AskState; mine: boolean }
export type GuestState = { until: number; asked: Asked[] }
export type GuestPage = GuestState & { records: GuestRecord[]; more: boolean }

type Session = { id: string; expires_at: number }

function parseRecord(x: unknown): number {
  if (!Number.isSafeInteger(x) || (x as number) <= 0) throw new SyncError(400, 'Bad record')
  return x as number
}

function parseRecords(x: unknown): string {
  if (!Array.isArray(x) || !x.length || x.length > PAGE) throw new SyncError(400, 'Bad records')
  const text = (v: unknown) => typeof v === 'string'
  const maybe = (v: unknown, type: string) => v === undefined || typeof v === type
  // only these go in, so nothing else about a record can be sent to a guest by mistake
  const value = JSON.stringify(
    (x as Partial<GuestRecord>[]).map((r) => {
      if (!r || !text(r.title) || !text(r.artist) || !maybe(r.year, 'number') || !maybe(r.format, 'string') || !maybe(r.cover, 'string')) {
        throw new SyncError(400, 'Bad records')
      }
      return { id: parseRecord(r.id), title: r.title, artist: r.artist, year: r.year, format: r.format, cover: r.cover }
    }),
  )
  if (value.length > MAX_PAGE) throw new SyncError(413, 'Too many records')
  return value
}

// ---- for guests ----

async function opened(db: DB, code: unknown, now: number): Promise<Session> {
  if (typeof code !== 'string' || !/^[\w-]{22}$/.test(code)) throw new SyncError(404, 'No session')
  const id = await sha256(code)
  const s = await db
    .prepare(
      `SELECT id, expires_at FROM guest_sessions
       WHERE (id = ?1 OR account = (SELECT account FROM guest_codes WHERE id = ?1)) AND expires_at > ?2 AND ready = 1`,
    )
    .bind(id, now)
    .first<Session>()
  if (s) return s
  // a printed code is still good for the next one
  if (await count(db, 'SELECT COUNT(*) AS n FROM guest_codes WHERE id = ?1', id)) throw new SyncError(412, 'Not open right now')
  throw new SyncError(404, 'No session')
}

async function read(db: DB, s: Session, visitor: string): Promise<GuestState> {
  const { results } = await db
    .prepare('SELECT record, state, visitor FROM guest_requests WHERE session = ?1')
    .bind(s.id)
    .all<{ record: number; state: AskState; visitor: string }>()
  return { until: s.expires_at, asked: results.map((r) => ({ record: r.record, state: r.state, mine: r.visitor === visitor })) }
}

export async function state(db: DB, code: unknown, token: unknown, now = Date.now()): Promise<GuestState> {
  const s = await opened(db, code, now)
  return read(db, s, await visitorIn(s.id, token))
}

export async function records(db: DB, code: unknown, token: unknown, page: unknown, now = Date.now()): Promise<GuestPage> {
  const s = await opened(db, code, now)
  const n = parseCursor(page)
  const { results } = await db
    .prepare('SELECT page, value FROM guest_records WHERE session = ?1 AND page IN (?2, ?3)')
    .bind(s.id, n, n + 1)
    .all<{ page: number; value: string }>()
  return {
    ...(await read(db, s, await visitorIn(s.id, token))),
    records: JSON.parse(results.find((r) => r.page === n)?.value ?? '[]') as GuestRecord[],
    more: results.some((r) => r.page === n + 1),
  }
}

export async function ask(db: DB, code: unknown, token: unknown, record: unknown, now = Date.now()): Promise<GuestState> {
  const s = await opened(db, code, now)
  const visitor = await visitorIn(s.id, token)
  const id = parseRecord(record)
  const there = await db
    .prepare(
      `SELECT 1 AS found FROM guest_records g, json_each(g.value) r
       WHERE g.session = ?1 AND json_extract(r.value, '$.id') = ?2 LIMIT 1`,
    )
    .bind(s.id, id)
    .first()
  if (!there) throw new SyncError(400, 'Bad record')
  const n = (await db
    .prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(state = 'waiting'), 0) AS waiting, COALESCE(SUM(visitor = ?2), 0) AS mine,
         COALESCE(SUM(visitor = ?2 AND state = 'waiting'), 0) AS mineWaiting
       FROM guest_requests WHERE session = ?1`,
    )
    .bind(s.id, visitor)
    .first<{ total: number; waiting: number; mine: number; mineWaiting: number }>())!
  if (n.mineWaiting >= WAITING) throw new SyncError(422, 'Wait for one to be played')
  if (n.mine >= EACH || n.waiting >= ALL_WAITING || n.total >= ALL) throw new SyncError(423, 'No more requests')
  const { meta } = await db
    .prepare('INSERT INTO guest_requests (session, record, visitor, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING')
    .bind(s.id, id, visitor, now)
    .run()
  // asked twice by the same guest, after an answer that got lost, is fine
  if (!meta.changes) {
    const mine = await count(
      db,
      "SELECT COUNT(*) AS n FROM guest_requests WHERE session = ?1 AND record = ?2 AND visitor = ?3 AND state = 'waiting'",
      s.id,
      id,
      visitor,
    )
    if (!mine) throw new SyncError(409, 'Asked for already')
  }
  return read(db, s, visitor)
}

export async function unask(db: DB, code: unknown, token: unknown, record: unknown, now = Date.now()): Promise<GuestState> {
  const s = await opened(db, code, now)
  const visitor = await visitorIn(s.id, token)
  await db
    .prepare("DELETE FROM guest_requests WHERE session = ?1 AND record = ?2 AND visitor = ?3 AND state = 'waiting'")
    .bind(s.id, parseRecord(record), visitor)
    .run()
  return read(db, s, visitor)
}

// ---- for whoever opened it, on the device they did ----

async function own(db: DB, account: string, device: string, now: number): Promise<Session> {
  const s = await db
    .prepare('SELECT id, expires_at FROM guest_sessions WHERE account = ?1 AND device = ?2 AND expires_at > ?3')
    .bind(account, await sha256(device), now)
    .first<Session>()
  if (!s) throw new SyncError(404, 'No session')
  return s
}

// Opens one, in place of any other the account has
export async function start(db: DB, account: string, device: string, now = Date.now()): Promise<{ code: string; until: number }> {
  const code = newId()
  const until = now + LASTS
  await db.batch([
    db.prepare('DELETE FROM guest_sessions WHERE account = ?1').bind(account),
    db
      .prepare('INSERT INTO guest_sessions (id, account, device, expires_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256(code), account, await sha256(device), until),
  ])
  return { code, until }
}

export async function addRecords(db: DB, account: string, device: string, page: unknown, list: unknown, last: boolean, now = Date.now()) {
  const s = await own(db, account, device, now)
  const n = parseCursor(page)
  if (n >= MAX_PAGES) throw new SyncError(413, 'Too many records')
  await db
    .prepare('INSERT INTO guest_records (session, page, value) VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET value = excluded.value')
    .bind(s.id, n, parseRecords(list))
    .run()
  if (last) await db.prepare('UPDATE guest_sessions SET ready = 1 WHERE id = ?1').bind(s.id).run()
}

export async function requests(db: DB, account: string, device: string, now = Date.now()): Promise<{ until: number; waiting: number[] }> {
  const s = await own(db, account, device, now)
  const { results } = await db
    .prepare("SELECT record FROM guest_requests WHERE session = ?1 AND state = 'waiting' ORDER BY at, record")
    .bind(s.id)
    .all<{ record: number }>()
  return { until: s.expires_at, waiting: results.map((r) => r.record) }
}

export async function answer(db: DB, account: string, device: string, record: unknown, state: unknown, now = Date.now()) {
  const s = await own(db, account, device, now)
  await db
    .prepare('UPDATE guest_requests SET state = ?3 WHERE session = ?1 AND record = ?2')
    .bind(s.id, parseRecord(record), oneOf(['played', 'dismissed'], state, 'answer'))
    .run()
}

export async function end(db: DB, account: string, device: string) {
  await db
    .prepare('DELETE FROM guest_sessions WHERE account = ?1 AND device = ?2')
    .bind(account, await sha256(device))
    .run()
}

// ---- the code to print ----

// Made the first time it's asked for. One that can't be read back, since the server's key changed, is replaced.
export async function printed(env: SyncEnv, account: string): Promise<{ code: string }> {
  const read = () => env.DB.prepare('SELECT code FROM guest_codes WHERE account = ?1').bind(account).first<{ code: string }>()
  let row = await read()
  if (!row) {
    const code = newId()
    await env.DB.prepare('INSERT INTO guest_codes (account, id, code) VALUES (?1, ?2, ?3) ON CONFLICT (account) DO NOTHING')
      .bind(account, await sha256(code), await seal(env, code))
      .run()
    row = (await read())!
  }
  const code = await unseal(env, row.code).catch(() => null)
  return code ? { code } : replacePrinted(env, account)
}

export async function replacePrinted(env: SyncEnv, account: string): Promise<{ code: string }> {
  const code = newId()
  await env.DB.prepare(
    'INSERT INTO guest_codes (account, id, code) VALUES (?1, ?2, ?3) ON CONFLICT (account) DO UPDATE SET id = excluded.id, code = excluded.code',
  )
    .bind(account, await sha256(code), await seal(env, code))
    .run()
  return { code }
}
