import type { KeptLogin } from '../../worker/password'
import type { Login } from '../../worker/confirm'
import { getSetting, setSetting, db } from '../db/db'

// The Discogs sign-in an account can keep on Platter's server, so its password alone gets a new device all the
// way in. It's locked here before it's sent: the sign-in with a random key, and that key with the password.

const enc = new TextEncoder()
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

// Slow on purpose, so guessing is too. The salt has the name in it, so the same password gives every account
// something different.
export async function stretch(password: string, salt: string, iterations: number): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, base, 256))
}

// can't be read back out, even by the app
const aesKey = (bytes: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])

async function lock(key: CryptoKey, bytes: Uint8Array<ArrayBuffer>) {
  const iv = random(12)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  return b64(new Uint8Array([...iv, ...ct]))
}

async function unlock(key: CryptoKey, locked: string) {
  const all = unb64(locked)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12)))
}

// Not the proof the server is sent, which has its own salt: neither can be worked out from the other
const passwordKey = async (name: string, password: string) =>
  aesKey(await stretch(password, `platter-login\n${name.toLowerCase()}`, 600_000))

const lockLogin = (key: CryptoKey, login: Login) => lock(key, enc.encode(JSON.stringify(login)))

export async function keepLogin(name: string, password: string, login: Login): Promise<{ kept: KeptLogin; key: CryptoKey }> {
  const bytes = random(32)
  const key = await aesKey(bytes)
  const [locked, sealed] = await Promise.all([lock(await passwordKey(name, password), bytes), lockLogin(key, login)])
  return { kept: { id: b64(random(12)), key: locked, login: sealed }, key }
}

export async function openLogin(name: string, password: string, kept: KeptLogin): Promise<{ login: Login; key: CryptoKey }> {
  const key = await aesKey(await unlock(await passwordKey(name, password), kept.key))
  return { login: JSON.parse(new TextDecoder().decode(await unlock(key, kept.login))) as Login, key }
}

// ---- this device's copy of the key ----

// per device, so it's never synced or backed up. token: a fingerprint of the sign-in it last locked.
const KEY = 'loginKey'
type Held = { id: string; key: CryptoKey; token: string }

const fingerprint = async (login: Login) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(login)))))

export const holdKey = async (id: string, key: CryptoKey, login: Login) =>
  setSetting(KEY, { id, key, token: await fingerprint(login) } satisfies Held)
export const dropKey = () => db.settings.delete(KEY)

// After logging in to Discogs again: the new sign-in, locked and ready to send. null when there's nothing to
// send, because this device has no key or has sent this one.
export async function newerLogin(login: Login): Promise<{ id: string; login: string; sent: () => Promise<unknown> } | null> {
  const held = await getSetting<Held>(KEY)
  if (!held || held.token === (await fingerprint(login))) return null
  return { id: held.id, login: await lockLogin(held.key, login), sent: () => holdKey(held.id, held.key, login) }
}
