// The account's password. The browser stretches it into a proof and only sends that. An account can also
// keep its Discogs sign-in here, locked in the browser with the password, so the password alone is enough
// on a new device. The server never has what opens it.

import { readKept, toKeep, type KeptLogin } from './keptLogin'
import { newDevice, NO_LABEL, type DeviceLabel } from './devices'
import { hmacSha256, sha256 } from './crypto'
import { SyncError, type SyncEnv } from './shared'

// What's kept of a proof. With the server's key mixed in, a copy of the database isn't enough to guess
// passwords with. Older ones are plain fingerprints until the next time they're used.
async function fingerprints(env: SyncEnv, proof: string): Promise<string[]> {
  const plain = await sha256(proof)
  return env.SYNC_KEY ? [`mac1:${await hmacSha256(env.SYNC_KEY, `password\n${proof}`)}`, plain] : [plain]
}

export function parseProof(x: unknown): string {
  if (typeof x !== 'string' || !/^[0-9a-f]{64}$/.test(x)) throw new SyncError(400, 'Bad password')
  return x
}

// The limiter counts by the minute, and separately in each of Cloudflare's locations. This is the whole day, everywhere.
export const TRIES = 50
const DAY = 24 * 60 * 60 * 1000
// Counted before the password is checked, so tries sent all at once count too. ?1 is the day.
const COUNT_TRY = 'tries = CASE WHEN tries_day = ?1 THEN tries + 1 ELSE 1 END, tries_day = ?1'
const tooManyTries = () => new SyncError(423, 'Too many wrong passwords today')

type Found = { id: string; name: string; discogs_id: number | null; proof: string; kept_login: string | null; tries: number }

// Lets a browser in with a password, which never makes an account. One that's logged in to Discogs finds
// its account by Discogs user ID. A browser with only the password finds it by name, and gets the kept
// sign-in back.
export async function signIn(
  env: SyncEnv,
  who: { discogsId: number } | { name: string },
  proof: string,
  now = Date.now(),
  label: DeviceLabel = NO_LABEL,
): Promise<{ device: string; name: string; discogsId: number | null; login: KeptLogin | null }> {
  const db = env.DB
  const alone = 'name' in who
  const { results } = await db
    .prepare(
      `UPDATE accounts SET ${COUNT_TRY}
       WHERE proof IS NOT NULL AND ${alone ? 'name = ?2 AND discogs_id IS NOT NULL' : 'discogs_id = ?2'}
       RETURNING id, name, discogs_id, proof, kept_login, tries`,
    )
    .bind(Math.floor(now / DAY), alone ? who.name : who.discogsId)
    .all<Found>()
  const open = results.filter((a) => a.tries <= TRIES)
  if (results.length && !open.length) throw tooManyTries()
  const prints = await fingerprints(env, proof)
  const found = open.find((a) => prints.includes(a.proof))
  if (!found) throw new SyncError(401, 'Wrong password')
  await db.prepare('UPDATE accounts SET tries = 0, proof = ?2 WHERE id = ?1 AND proof = ?3').bind(found.id, prints[0], found.proof).run()
  const login = alone ? await readKept(env, found.kept_login) : null
  if (alone && !login) throw new SyncError(409, 'No Discogs sign-in kept')
  return { device: await newDevice(db, found.id, now, label), name: found.name, discogsId: found.discogs_id, login }
}

// Keeps the Discogs sign-in with the password there is, or stops keeping it. The password is checked first, since
// a typo would lock the sign-in with something that never gets in. Wrong ones count like any other.
export async function keepWithPassword(env: SyncEnv, account: string, login: unknown, proof: string | null, now = Date.now()) {
  if (!login) {
    await env.DB.prepare('UPDATE accounts SET kept_login = NULL WHERE id = ?1').bind(account).run()
    return
  }
  const row = await env.DB.prepare(`UPDATE accounts SET ${COUNT_TRY} WHERE id = ?2 AND proof IS NOT NULL RETURNING proof, tries`)
    .bind(Math.floor(now / DAY), account)
    .first<{ proof: string; tries: number }>()
  if (row && row.tries > TRIES) throw tooManyTries()
  const prints = proof ? await fingerprints(env, proof) : []
  if (!row || !prints.includes(row.proof)) throw new SyncError(401, 'Wrong password')
  await env.DB.prepare('UPDATE accounts SET kept_login = ?2, proof = ?3, tries = 0 WHERE id = ?1 AND proof = ?4')
    .bind(account, await toKeep(env, login), prints[0], row.proof)
    .run()
}

// A new password opens nothing the old one locked, so the kept sign-in is replaced with it, or goes
export async function setPassword(env: SyncEnv, account: string, proof: string, login?: unknown) {
  const kept = await toKeep(env, login)
  await env.DB.prepare('UPDATE accounts SET proof = ?2, kept_login = ?3, tries = 0 WHERE id = ?1')
    .bind(account, (await fingerprints(env, proof))[0], kept)
    .run()
}
