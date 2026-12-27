// The account's password. The browser stretches it into a proof and only sends that. An account can also
// keep its Discogs sign-in here, locked in the browser with the password, so the password alone is enough
// on a new device. The server never has what opens it.

import { newDevice, seal, sha256, SyncError, unb64, unseal, UNSAID, type About, type SyncEnv } from './sync'

// key: a random key, locked with the password. login: the Discogs sign-in, locked with that key. A device that
// has the key can lock a newer sign-in without asking for the password. id: changes with the password, so a
// device with an older key can't save something the new password doesn't open.
export type KeptLogin = { id: string; key: string; login: string }

const text = (x: unknown, max: number): string => {
  if (typeof x !== 'string' || !x || x.length > max || !/^[\w+/=-]+$/.test(x)) throw new SyncError(400, 'Bad sign-in')
  return x
}

function parseKept(x: unknown): KeptLogin {
  const k = x as Partial<KeptLogin> | null
  return { id: text(k?.id, 40), key: text(k?.key, 200), login: text(k?.login, 1000) }
}

const read = async (env: SyncEnv, stored: string | null): Promise<KeptLogin | null> =>
  stored
    ? await unseal(env, stored)
        .then((s) => JSON.parse(s) as KeptLogin)
        // the server's key was changed since
        .catch(() => null)
    : null

// What's kept of a proof. With the server's key mixed in, a copy of the database isn't enough to guess
// passwords with. Older ones are plain fingerprints until the next time they're used.
async function fingerprints(env: SyncEnv, proof: string): Promise<string[]> {
  const plain = await sha256(proof)
  if (!env.SYNC_KEY) return [plain]
  const key = await crypto.subtle.importKey('raw', unb64(env.SYNC_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`password\n${proof}`)))
  return [`mac1:${[...mac].map((b) => b.toString(16).padStart(2, '0')).join('')}`, plain]
}

// The limiter counts by the minute, and separately in each of Cloudflare's locations. This is the whole day, everywhere.
export const TRIES = 50
const DAY = 24 * 60 * 60 * 1000

type Found = { id: string; name: string; discogs_id: number | null; proof: string; kept_login: string | null; tries: number }

// Lets a browser in with a password, which never makes an account. One that's logged in to Discogs finds
// its account by Discogs user ID, or by name when it hasn't been tied to one (made before the server
// could confirm them). `alone` is for a browser with only the password: it finds the account by name, and
// gets the kept sign-in back.
export async function signIn(
  env: SyncEnv,
  who: { discogsId?: number; name: string; alone?: boolean },
  proof: string,
  now = Date.now(),
  about: About = UNSAID,
): Promise<{ device: string; name: string; discogsId: number | null; login: KeptLogin | null }> {
  const db = env.DB
  // counted before it's checked, so tries sent all at once count too
  const { results } = await db
    .prepare(
      `UPDATE accounts SET tries = CASE WHEN tries_day = ?1 THEN tries + 1 ELSE 1 END, tries_day = ?1
       WHERE proof IS NOT NULL AND ${who.alone ? 'name = ?2 AND discogs_id IS NOT NULL' : '(discogs_id = ?3 OR (name = ?2 AND discogs_id IS NULL))'}
       RETURNING id, name, discogs_id, proof, kept_login, tries`,
    )
    .bind(Math.floor(now / DAY), who.name, ...(who.alone ? [] : [who.discogsId ?? null]))
    .all<Found>()
  const open = results.filter((a) => a.tries <= TRIES)
  if (results.length && !open.length) throw new SyncError(423, 'Too many wrong passwords today')
  const prints = await fingerprints(env, proof)
  const found = open.find((a) => prints.includes(a.proof))
  if (!found) throw new SyncError(401, 'Wrong password')
  await db.prepare('UPDATE accounts SET tries = 0, proof = ?2 WHERE id = ?1 AND proof = ?3').bind(found.id, prints[0], found.proof).run()
  const login = who.alone ? await read(env, found.kept_login) : null
  if (who.alone && !login) throw new SyncError(409, 'No Discogs sign-in kept')
  return { device: await newDevice(db, found.id, now, about), name: found.name, discogsId: found.discogs_id, login }
}

// A new password opens nothing the old one locked, so the kept sign-in is replaced with it, or goes
export async function setPassword(env: SyncEnv, account: string, proof: string, login?: unknown) {
  const kept = login ? await seal(env, JSON.stringify(parseKept(login))) : null
  await env.DB.prepare('UPDATE accounts SET proof = ?2, kept_login = ?3, tries = 0 WHERE id = ?1')
    .bind(account, (await fingerprints(env, proof))[0], kept)
    .run()
}

// A newer Discogs sign-in, from a device that has the key
export async function replaceLogin(env: SyncEnv, account: string, id: unknown, login: unknown) {
  const row = await env.DB.prepare('SELECT kept_login FROM accounts WHERE id = ?1').bind(account).first<{ kept_login: string | null }>()
  const kept = await read(env, row?.kept_login ?? null)
  if (!kept || kept.id !== id) throw new SyncError(409, 'The password was changed')
  const next = await seal(env, JSON.stringify({ ...kept, login: text(login, 1000) }))
  const r = await env.DB.prepare('UPDATE accounts SET kept_login = ?2 WHERE id = ?1 AND kept_login = ?3')
    .bind(account, next, row!.kept_login)
    .run()
  if (!r.meta.changes) throw new SyncError(409, 'The password was changed')
}
