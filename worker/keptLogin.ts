// The Discogs sign-in an account can keep here, so its password or a passkey is enough on a new device. It's
// locked in the browser, and the server never has what opens it. Each way in has its own copy.

import { seal, unseal } from './crypto'
import { SyncError, type SyncEnv } from './shared'

// key: a random key, locked with the password or passkey. login: the Discogs sign-in, locked with that key. A
// device that has the key can lock a newer sign-in without asking for the password or passkey again. id: new
// each time, so a device with an older key can't save something the new one doesn't open.
export type KeptLogin = { id: string; key: string; login: string }

const text = (x: unknown, max: number): string => {
  if (typeof x !== 'string' || !x || x.length > max || !/^[\w+/=-]+$/.test(x)) throw new SyncError(400, 'Bad sign-in')
  return x
}

// Ready to store: checked, and sealed with the server's key too. null when there's none.
export async function toKeep(env: SyncEnv, x: unknown): Promise<string | null> {
  if (!x) return null
  const k = x as Partial<KeptLogin>
  return seal(env, JSON.stringify({ id: text(k.id, 40), key: text(k.key, 200), login: text(k.login, 1000) } satisfies KeptLogin))
}

export const readKept = async (env: SyncEnv, stored: string | null | undefined): Promise<KeptLogin | null> =>
  stored
    ? await unseal(env, stored)
        .then((s) => JSON.parse(s) as KeptLogin)
        // the server's key was changed since
        .catch(() => null)
    : null

// A newer Discogs sign-in, from a device that has the key: the password's copy, or one passkey's
export async function replaceLogin(env: SyncEnv, account: string, id: unknown, login: unknown, passkey?: unknown) {
  const key = passkey === undefined ? null : text(passkey, 1400)
  // both use ?1 and ?2, so either can be bound the same way
  const [table, where] = key === null ? ['accounts', 'id = ?1 AND ?2 IS NULL'] : ['passkeys', 'account = ?1 AND id = ?2']
  const row = await env.DB.prepare(`SELECT kept_login FROM ${table} WHERE ${where}`)
    .bind(account, key)
    .first<{ kept_login: string | null }>()
  const kept = await readKept(env, row?.kept_login)
  if (!kept || kept.id !== id) throw new SyncError(409, 'That key was replaced')
  const r = await env.DB.prepare(`UPDATE ${table} SET kept_login = ?3 WHERE ${where} AND kept_login = ?4`)
    .bind(account, key, await toKeep(env, { ...kept, login }), row!.kept_login)
    .run()
  if (!r.meta.changes) throw new SyncError(409, 'That key was replaced')
}
