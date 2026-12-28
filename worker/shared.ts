// What the rest of the Worker is built from: the database, refusals, and checks on what browsers send

// The parts of D1 used here, so tests can run the same code on SQLite
export type Stmt = {
  bind(...values: unknown[]): Stmt
  all<T>(): Promise<{ results: T[] }>
  first<T>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
export type DB = {
  prepare(sql: string): Stmt
  batch(stmts: Stmt[]): Promise<{ results?: unknown[]; meta: { changes: number } }[]>
}

export type SyncEnv = {
  DB: DB
  SYNC_KEY?: string // base64, 32 bytes; encrypts secrets like the ListenBrainz token and Last.fm session
}

// A request that's turned down, with the status the app goes by
export class SyncError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export const MAX_PUSH = 200 // rows in one request

// For a query that starts with SELECT COUNT(*) AS n
export const count = async (db: DB, sql: string, ...values: unknown[]) =>
  (
    await db
      .prepare(sql)
      .bind(...values)
      .first<{ n: number }>()
  )?.n ?? 0

// ---- checking what was sent ----

export function parseId(x: unknown, what: string, max = 100): string {
  if (typeof x !== 'string' || !x || x.length > max) throw new SyncError(400, `Bad ${what}`)
  return x
}

export function parseName(x: unknown): string {
  if (typeof x !== 'string' || !x.trim() || x.length > 100) throw new SyncError(400, 'Bad name')
  return x.trim().toLowerCase()
}

export function parseCursor(x: unknown): number {
  const n = Number(x ?? 0)
  if (!Number.isInteger(n) || n < 0) throw new SyncError(400, 'Bad cursor')
  return n
}

export function oneOf<T extends string>(list: readonly T[], x: unknown, what: string): T {
  if (!(list as readonly unknown[]).includes(x)) throw new SyncError(400, `Bad ${what}`)
  return x as T
}

// JSON from the database, or `empty` when there's none or it no longer reads
export function readJson<T>(stored: string | null | undefined, parse: (x: unknown) => T, empty: T): T {
  try {
    return stored ? parse(JSON.parse(stored)) : empty
  } catch {
    return empty
  }
}
