// Cloud sync: keeps what a person saves in Platter (plays, value history, settings…) so every
// device they use gets the same. An account belongs to a Discogs user, confirmed by the server
// (account.ts). The ways in are in password.ts, passkeys.ts, and devices.ts.

import { categoryOf, parseOff, type Category } from './categories'
import { seal, unseal } from './crypto'
import { MAX_PUSH, SyncError, type DB, type SyncEnv } from './shared'

export type InRow = { kind: string; key: string; value: string | null; updatedAt: number; deleted?: boolean; ifSeq?: number }
export type OutRow = { kind: string; key: string; value: string | null; updatedAt: number; deleted: boolean; seq: number }

const KINDS = new Set(['play', 'value', 'cover', 'year', 'length', 'barcode', 'batch', 'setting', 'pref'])
// encrypted at rest; the key is a Worker secret, not in the database
const SECRET = new Set(['setting:listenbrainz', 'setting:lastfm'])

const MAX_PULL = 1000
const MAX_VALUE = 100_000

// ---- what syncs ----

// The rows a category covers, as a WHERE clause on kind and key
function rowsOf(c: Category): string {
  switch (c) {
    case 'plays':
      return "kind = 'play'"
    case 'value':
      return "kind = 'value'"
    case 'covers':
      return "kind = 'cover'"
    case 'batch':
      return "(kind = 'batch' OR (kind = 'setting' AND key = 'batchShared'))"
    case 'listenbrainz':
      return "(kind = 'setting' AND key IN ('listenbrainz', 'lastfm'))"
    case 'catalog':
      return "kind IN ('year', 'length', 'barcode')"
    case 'settings':
      return "(kind = 'pref' OR (kind = 'setting' AND key NOT IN ('listenbrainz', 'lastfm', 'batchShared')))"
  }
}

// Switching a category off deletes what the server has of it; devices keep their own
export async function setOff(db: DB, account: string, off: unknown): Promise<Category[]> {
  const list = parseOff(off)
  await db.batch([
    db.prepare('UPDATE accounts SET off = ?2 WHERE id = ?1').bind(account, JSON.stringify(list)),
    ...list.map((c) => db.prepare(`DELETE FROM rows WHERE account = ?1 AND ${rowsOf(c)}`).bind(account)),
  ])
  return list
}

// ---- push and pull ----

export function parseRows(x: unknown): InRow[] {
  if (!Array.isArray(x) || x.length > MAX_PUSH) throw new SyncError(400, 'Bad rows')
  return x.map((r: InRow) => {
    const ok =
      r &&
      KINDS.has(r.kind) &&
      typeof r.key === 'string' &&
      r.key.length > 0 &&
      r.key.length <= 200 &&
      (r.value === null || (typeof r.value === 'string' && r.value.length <= MAX_VALUE)) &&
      Number.isFinite(r.updatedAt) &&
      (r.ifSeq === undefined || Number.isInteger(r.ifSeq))
    if (!ok) throw new SyncError(400, 'Bad row')
    const deleted = Boolean(r.deleted) || r.value === null
    return { kind: r.kind, key: r.key, value: deleted ? null : r.value, updatedAt: r.updatedAt, deleted, ifSeq: r.ifSeq }
  })
}

async function accountState(db: DB, account: string): Promise<{ seq: number; off: Category[] } | null> {
  const acc = await db.prepare('SELECT seq, off FROM accounts WHERE id = ?1').bind(account).first<{ seq: number; off: string }>()
  return acc && { seq: acc.seq, off: parseOff(JSON.parse(acc.off)) }
}

// Saves rows; the newest edit of each wins, and rows in a switched-off category are left out. A row
// with ifSeq is only saved if nothing changed it since the device last saw it (seq 0: it doesn't
// exist yet), which is how two devices can't both start adding the same batch record. Returns each
// row's new seq, or 0 where it wasn't saved.
export async function push(env: SyncEnv, account: string, input: InRow[]): Promise<{ seq: number; seqs: number[] }> {
  const db = env.DB
  const acc = await accountState(db, account)
  if (!acc) throw new SyncError(401, 'Not signed in to sync')
  const off = new Set(acc.off)
  const keep = input.map((r) => !off.has(categoryOf(r.kind, r.key)))
  const rows = input.filter((_, i) => keep[i])
  if (!rows.length) return { seq: acc.seq, seqs: input.map(() => 0) }

  const values = await Promise.all(rows.map((r) => (r.value !== null && SECRET.has(`${r.kind}:${r.key}`) ? seal(env, r.value) : r.value)))
  const n = rows.length
  // every row gets the next number up, all in one transaction, so a pull never sees half a push
  const stmts = [
    db.prepare('UPDATE accounts SET seq = seq + ?2 WHERE id = ?1').bind(account, n),
    ...rows.map((r, i) => {
      const seq = `(SELECT seq FROM accounts WHERE id = ?1) - ${n - 1 - i}`
      const insert = `INSERT INTO rows (account, kind, key, value, updated_at, deleted, seq) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ${seq})
        ON CONFLICT (account, kind, key)`
      const all = [account, r.kind, r.key, values[i], r.updatedAt, r.deleted || values[i] === null ? 1 : 0]
      if (r.ifSeq === undefined) {
        return db
          .prepare(
            `${insert} DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
               deleted = excluded.deleted, seq = excluded.seq
             WHERE excluded.updated_at > rows.updated_at`,
          )
          .bind(...all)
      }
      if (r.ifSeq === 0) return db.prepare(`${insert} DO NOTHING`).bind(...all)
      return db
        .prepare(
          `UPDATE rows SET value = ?4, updated_at = ?5, deleted = ?6, seq = ${seq}
           WHERE account = ?1 AND kind = ?2 AND key = ?3 AND seq = ?7`,
        )
        .bind(...all, r.ifSeq)
    }),
    db.prepare('SELECT seq FROM accounts WHERE id = ?1').bind(account),
  ]
  const results = await db.batch(stmts)
  const last = (results.at(-1)?.results?.[0] as { seq: number } | undefined)?.seq ?? 0
  const saved = rows.map((_, i) => (results[i + 1].meta.changes > 0 ? last - (n - 1 - i) : 0))
  let j = 0
  return { seq: last, seqs: keep.map((k) => (k ? saved[j++] : 0)) }
}

export async function pull(
  env: SyncEnv,
  account: string,
  since: number,
): Promise<{ rows: OutRow[]; seq: number; more: boolean; off: Category[] }> {
  const db = env.DB
  const acc = await accountState(db, account)
  if (!acc) throw new SyncError(401, 'Not signed in to sync')
  const { results } = await db
    .prepare('SELECT kind, key, value, updated_at, deleted, seq FROM rows WHERE account = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3')
    .bind(account, since, MAX_PULL)
    .all<{ kind: string; key: string; value: string | null; updated_at: number; deleted: number; seq: number }>()
  const rows = await Promise.all(
    results.map(async (r) => ({
      kind: r.kind,
      key: r.key,
      value: r.value !== null && SECRET.has(`${r.kind}:${r.key}`) ? await unseal(env, r.value) : r.value,
      updatedAt: r.updated_at,
      deleted: r.deleted === 1,
      seq: r.seq,
    })),
  )
  const more = rows.length === MAX_PULL
  // A push saves its rows and the account's seq together, so everything up to acc.seq was already
  // there for the query above. Numbers taken by edits that lost to a newer one leave gaps.
  const seq = more ? rows.at(-1)!.seq : Math.max(since, acc.seq, rows.at(-1)?.seq ?? 0)
  return { rows, seq, more, off: acc.off }
}
