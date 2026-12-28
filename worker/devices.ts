// The browsers that are in an account. Each holds a key of its own, kept here only as a fingerprint, and
// one that's in can hand out a short pairing code to let another in.

import { b64url, random, sha256 } from './crypto'
import { SyncError, type DB } from './shared'

// What the browser calls itself ("Safari on iPhone") and what sort of thing it is, for the device list
export function parseDeviceName(x: unknown): string | null {
  return typeof x === 'string' && x.trim() ? x.trim().slice(0, 60) : null
}

const KINDS_OF_DEVICE = ['phone', 'tablet', 'computer'] as const
export type DeviceKind = (typeof KINDS_OF_DEVICE)[number]

export function parseDeviceKind(x: unknown): DeviceKind | null {
  return KINDS_OF_DEVICE.includes(x as DeviceKind) ? (x as DeviceKind) : null
}

// What a browser says about itself when it gets in
export type DeviceLabel = { name: string | null; kind: DeviceKind | null }
export const NO_LABEL: DeviceLabel = { name: null, kind: null }

export async function newDevice(db: DB, account: string, now: number, label: DeviceLabel = NO_LABEL): Promise<string> {
  const token = b64url(random(32))
  await db
    .prepare('INSERT INTO devices (token, account, created_at, name, kind, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?3)')
    .bind(await sha256(token), account, now, label.name, label.kind)
    .run()
  return token
}

const SEEN_EVERY = 60 * 60 * 1000

export async function deviceAccount(db: DB, device: unknown, now = Date.now()): Promise<string> {
  if (typeof device !== 'string' || !device || device.length > 100) throw new SyncError(401, 'Not signed in to sync')
  const token = await sha256(device)
  const row = await db
    .prepare('SELECT account, last_seen_at FROM devices WHERE token = ?1')
    .bind(token)
    .first<{ account: string; last_seen_at: number | null }>()
  if (!row) throw new SyncError(401, 'Not signed in to sync')
  // for the device list; an hour is close enough, and saves a write on every request
  if ((row.last_seen_at ?? 0) < now - SEEN_EVERY)
    await db.prepare('UPDATE devices SET last_seen_at = ?2 WHERE token = ?1').bind(token, now).run()
  return row.account
}

// This browser stops syncing; the account and other devices carry on
export async function leave(db: DB, device: string) {
  await db
    .prepare('DELETE FROM devices WHERE token = ?1')
    .bind(await sha256(device))
    .run()
}

// ---- the list of them ----

export type DeviceInfo = {
  id: string
  name: string | null
  kind: DeviceKind | null
  createdAt: number
  lastSeenAt: number | null
  current: boolean
}

// Devices are told apart by the start of their key's fingerprint, never the key itself
const DEVICE_ID = 16
const parseDeviceId = (x: unknown) => {
  if (typeof x !== 'string' || x.length !== DEVICE_ID) throw new SyncError(400, 'Bad device')
  return x
}
const THIS_ONE = `account = ?1 AND substr(token, 1, ${DEVICE_ID}) = ?2`

export async function listDevices(db: DB, accountId: string, currentToken: string): Promise<DeviceInfo[]> {
  const { results } = await db
    .prepare(
      'SELECT token, name, kind, created_at, last_seen_at FROM devices WHERE account = ?1 ORDER BY COALESCE(last_seen_at, created_at) DESC',
    )
    .bind(accountId)
    .all<{ token: string; name: string | null; kind: DeviceKind | null; created_at: number; last_seen_at: number | null }>()
  return results.map((d) => ({
    id: d.token.slice(0, DEVICE_ID),
    name: d.name,
    kind: d.kind,
    createdAt: d.created_at,
    lastSeenAt: d.last_seen_at,
    current: d.token === currentToken,
  }))
}

export async function removeDevice(db: DB, accountId: string, id: unknown) {
  await db.prepare(`DELETE FROM devices WHERE ${THIS_ONE}`).bind(accountId, parseDeviceId(id)).run()
}

export async function renameDevice(db: DB, accountId: string, id: unknown, name: unknown) {
  const to = parseDeviceName(name)
  if (!to) throw new SyncError(400, 'Bad name')
  await db.prepare(`UPDATE devices SET name = ?3 WHERE ${THIS_ONE}`).bind(accountId, parseDeviceId(id), to).run()
}

// ---- pairing codes ----

const PAIRING_TTL = 10 * 60 * 1000
// no 0/O or 1/I, so a code read off a screen is typed right
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const normalCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '')

export async function newPairing(db: DB, account: string, now = Date.now()): Promise<{ code: string; expiresAt: number }> {
  const raw = [...random(6)].map((b) => ALPHABET[b % ALPHABET.length]).join('')
  const expiresAt = now + PAIRING_TTL
  await db.batch([
    db.prepare('DELETE FROM pairings WHERE expires_at < ?1 OR account = ?2').bind(now, account),
    db.prepare('INSERT INTO pairings (code, account, expires_at) VALUES (?1, ?2, ?3)').bind(await sha256(raw), account, expiresAt),
  ])
  return { code: `${raw.slice(0, 3)}-${raw.slice(3)}`, expiresAt }
}

export async function usePairing(
  db: DB,
  code: unknown,
  now = Date.now(),
  label: DeviceLabel = NO_LABEL,
): Promise<{ device: string; name: string }> {
  if (typeof code !== 'string' || normalCode(code).length !== 6) throw new SyncError(400, 'Bad code')
  const hash = await sha256(normalCode(code))
  const found = await db
    .prepare('SELECT p.account, a.name FROM pairings p JOIN accounts a ON a.id = p.account WHERE p.code = ?1 AND p.expires_at >= ?2')
    .bind(hash, now)
    .first<{ account: string; name: string }>()
  if (!found) throw new SyncError(401, 'That code is wrong or has expired')
  await db.prepare('DELETE FROM pairings WHERE code = ?1').bind(hash).run()
  return { device: await newDevice(db, found.account, now, label), name: found.name }
}
