// Passkeys for the Platter account: any number, each with a name. Registering needs a device that's
// already in; signing in with one gives this browser a device key, like a password or pairing code. One can also
// keep the account's Discogs sign-in, locked with the passkey, so it's enough by itself on a new device.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { accountByDiscogs, accountById } from './account'
import { readKept, toKeep, type KeptLogin } from './keptLogin'
import { newDevice, newId, SyncError, UNSAID, type About, type DB, type SyncEnv } from './sync'

// Passkeys belong to a domain, so they only work on the site (SITE in wrangler.jsonc) and in local
// testing. Preview links and 127.0.0.1 (an IP can't have passkeys) use the other ways in.
export type RelyingParty = { id: string; origin: string }

export function relyingParty(origin: string | null, site: string | undefined): RelyingParty {
  if (origin === 'http://localhost:5173') return { id: 'localhost', origin }
  const url = site ? new URL(site) : null
  if (!origin || !url || origin !== url.origin) throw new SyncError(400, "Passkeys don't work on this address")
  return { id: url.hostname, origin }
}

export const CHALLENGE_TTL = 5 * 60 * 1000

type PasskeyRow = {
  id: string
  account: string
  public_key: string
  counter: number
  transports: string
  name: string
  created_at: number
  last_used_at: number | null
  kept_login: string | null
}
// alone: it gets a new device in without a Discogs login
export type PasskeyInfo = { id: string; name: string; createdAt: number; lastUsedAt: number | null; alone: boolean }

const transportsOf = (r: PasskeyRow): string[] => {
  try {
    return JSON.parse(r.transports)
  } catch {
    return []
  }
}

export function parsePasskeyName(x: unknown): string {
  if (typeof x !== 'string' || !x.trim()) return 'Passkey'
  return x.trim().slice(0, 60)
}

async function rows(db: DB, account: string): Promise<PasskeyRow[]> {
  const { results } = await db.prepare('SELECT * FROM passkeys WHERE account = ?1 ORDER BY created_at').bind(account).all<PasskeyRow>()
  return results
}

async function saveChallenge(
  db: DB,
  account: string | null,
  challenge: string,
  purpose: 'register' | 'signin',
  now: number,
): Promise<string> {
  const id = newId()
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires_at < ?1').bind(now),
    db
      .prepare('INSERT INTO challenges (id, account, challenge, purpose, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(id, account, challenge, purpose, now + CHALLENGE_TTL),
  ])
  return id
}

// One use: taken out as it's read
async function takeChallenge(
  db: DB,
  id: unknown,
  purpose: 'register' | 'signin',
  now: number,
): Promise<{ account: string | null; challenge: string }> {
  if (typeof id !== 'string' || !id || id.length > 100) throw new SyncError(400, 'Bad challenge')
  const row = await db
    .prepare('SELECT account, challenge FROM challenges WHERE id = ?1 AND purpose = ?2 AND expires_at >= ?3')
    .bind(id, purpose, now)
    .first<{ account: string | null; challenge: string }>()
  await db.prepare('DELETE FROM challenges WHERE id = ?1').bind(id).run()
  if (!row) throw new SyncError(410, 'That took too long. Try again.')
  return row
}

// ---- adding one ----

export async function registerOptions(db: DB, account: string, rp: RelyingParty, now = Date.now()) {
  const acc = await accountById(db, account)
  if (!acc) throw new SyncError(401, 'Not signed in to sync')
  const options = await generateRegistrationOptions({
    rpName: 'Platter',
    rpID: rp.id,
    userName: acc.name,
    userID: new TextEncoder().encode(acc.id),
    attestationType: 'none',
    excludeCredentials: (await rows(db, account)).map((r) => ({ id: r.id, transports: transportsOf(r) })),
    // found without a username, and only after a face, fingerprint, or PIN: signing in with it alone needs both
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  return { id: await saveChallenge(db, account, options.challenge, 'register', now), options }
}

export async function register(
  db: DB,
  account: string,
  rp: RelyingParty,
  challengeId: unknown,
  response: unknown,
  name: string,
  now = Date.now(),
): Promise<PasskeyInfo> {
  const ch = await takeChallenge(db, challengeId, 'register', now)
  if (ch.account !== account) throw new SyncError(410, 'That took too long. Try again.')
  let result: Awaited<ReturnType<typeof verifyRegistrationResponse>>
  try {
    result = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: ch.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
    })
  } catch {
    throw new SyncError(400, "That passkey didn't work")
  }
  if (!result.verified) throw new SyncError(400, "That passkey didn't work")
  const c = result.registrationInfo.credential
  await db
    .prepare(
      'INSERT INTO passkeys (id, account, public_key, counter, transports, name, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (id) DO NOTHING',
    )
    .bind(c.id, account, isoBase64URL.fromBuffer(c.publicKey), c.counter, JSON.stringify(c.transports ?? []), name, now)
    .run()
  return { id: c.id, name, createdAt: now, lastUsedAt: null, alone: false }
}

// ---- signing in with one ----

// For the account of the Discogs user logged in here: only its passkeys are offered, and only they're
// accepted, so a passkey never brings in someone else's account. A browser with no Discogs login doesn't
// say whose it wants, and the passkey picked there does.
export async function signInOptions(db: DB, rp: RelyingParty, discogsId?: number, now = Date.now()) {
  if (discogsId === undefined) {
    const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'required' })
    return { id: await saveChallenge(db, null, options.challenge, 'signin', now), options }
  }
  const acc = await accountByDiscogs(db, discogsId)
  if (!acc?.passkeys) throw new SyncError(404, 'No passkeys for this account')
  const options = await generateAuthenticationOptions({
    rpID: rp.id,
    userVerification: 'preferred',
    allowCredentials: (await rows(db, acc.id)).map((r) => ({ id: r.id, transports: transportsOf(r) })),
  })
  return { id: await saveChallenge(db, acc.id, options.challenge, 'signin', now), options }
}

export async function signInWithPasskey(
  env: SyncEnv,
  rp: RelyingParty,
  challengeId: unknown,
  response: unknown,
  now = Date.now(),
  about: About = UNSAID,
): Promise<{ device: string; name: string; discogsId: number | null; login: KeptLogin | null }> {
  const db = env.DB
  const ch = await takeChallenge(db, challengeId, 'signin', now)
  const res = response as AuthenticationResponseJSON
  if (typeof res?.id !== 'string') throw new SyncError(400, "That passkey didn't work")
  const key = await db.prepare('SELECT * FROM passkeys WHERE id = ?1').bind(res.id).first<PasskeyRow>()
  const alone = ch.account === null
  if (!key || (!alone && key.account !== ch.account)) throw new SyncError(401, "That passkey isn't for this account")
  let result: Awaited<ReturnType<typeof verifyAuthenticationResponse>>
  try {
    result = await verifyAuthenticationResponse({
      response: res,
      expectedChallenge: ch.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: alone,
      credential: { id: key.id, publicKey: isoBase64URL.toBuffer(key.public_key), counter: key.counter, transports: transportsOf(key) },
    })
  } catch {
    throw new SyncError(401, "That passkey didn't work")
  }
  if (!result.verified) throw new SyncError(401, "That passkey didn't work")
  const login = alone ? await readKept(env, key.kept_login) : null
  if (alone && !login) throw new SyncError(409, 'No Discogs sign-in kept')
  await db
    .prepare('UPDATE passkeys SET counter = ?2, last_used_at = ?3 WHERE id = ?1')
    .bind(key.id, result.authenticationInfo.newCounter, now)
    .run()
  const acc = await accountById(db, key.account)
  if (!acc) throw new SyncError(401, "That passkey isn't for this account")
  return { device: await newDevice(db, acc.id, now, about), name: acc.name, discogsId: acc.discogsId, login }
}

// ---- managing them ----

export async function listPasskeys(db: DB, account: string): Promise<PasskeyInfo[]> {
  return (await rows(db, account)).map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    alone: r.kept_login !== null,
  }))
}

const parseKeyId = (x: unknown) => {
  if (typeof x !== 'string' || !x || x.length > 1400) throw new SyncError(400, 'Bad passkey')
  return x
}

export async function renamePasskey(db: DB, account: string, id: unknown, name: unknown) {
  await db
    .prepare('UPDATE passkeys SET name = ?3 WHERE account = ?1 AND id = ?2')
    .bind(account, parseKeyId(id), parsePasskeyName(name))
    .run()
}

// The Discogs sign-in, locked with this passkey, or nothing to stop keeping it
export async function keepWithPasskey(env: SyncEnv, account: string, id: unknown, login: unknown) {
  const r = await env.DB.prepare('UPDATE passkeys SET kept_login = ?3 WHERE account = ?1 AND id = ?2')
    .bind(account, parseKeyId(id), await toKeep(env, login))
    .run()
  if (!r.meta.changes) throw new SyncError(404, 'No such passkey')
}

export async function removePasskey(db: DB, account: string, id: unknown) {
  await db.prepare('DELETE FROM passkeys WHERE account = ?1 AND id = ?2').bind(account, parseKeyId(id)).run()
}
