import type { KeptLogin } from '../../worker/keptLogin'
import type { Login } from '../../worker/confirm'
import { getSetting, setSetting, db } from '../db/db'

// The Discogs sign-in an account can keep on Platter's server, so its password or a passkey gets a new
// device all the way in. It's locked here before it's sent: the sign-in with a random key, and that key with the
// password or passkey.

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
export const passwordKey = async (name: string, password: string) =>
  aesKey(await stretch(password, `platter-login\n${name.toLowerCase()}`, 600_000))

// The passkey's secret is already random, so it isn't slowed down like a password
export async function passkeyKey(secret: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode('platter-login') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

const lockLogin = (key: CryptoKey, login: Login) => lock(key, enc.encode(JSON.stringify(login)))

// way: what the password or passkey made
export async function keepLogin(way: CryptoKey, login: Login): Promise<{ kept: KeptLogin; key: CryptoKey }> {
  const bytes = random(32)
  const key = await aesKey(bytes)
  const [locked, sealed] = await Promise.all([lock(way, bytes), lockLogin(key, login)])
  return { kept: { id: b64(random(12)), key: locked, login: sealed }, key }
}

export async function openLogin(way: CryptoKey, kept: KeptLogin): Promise<{ login: Login; key: CryptoKey }> {
  const key = await aesKey(await unlock(way, kept.key))
  return { login: JSON.parse(new TextDecoder().decode(await unlock(key, kept.login))) as Login, key }
}

// ---- this device's copies of the keys ----

// One for each way in that was set up or used here. Per device, so they're never synced or backed up. passkey:
// which one it goes with, or none for the password. token: a fingerprint of the sign-in it last locked.
const KEYS = 'loginKey'
type Held = { id: string; key: CryptoKey; token: string; passkey?: string }

const fingerprint = async (login: Login) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(login)))))

// it was one key rather than a list when only passwords could do this
const heldKeys = async () => [(await getSetting<Held | Held[]>(KEYS)) ?? []].flat()

const replaceHeld = (passkey: string | undefined, next?: Held) =>
  db.transaction('rw', db.settings, async () =>
    setSetting(KEYS, [...(await heldKeys()).filter((h) => h.passkey !== passkey), ...(next ? [next] : [])]),
  )

export const holdKey = async (id: string, key: CryptoKey, login: Login, passkey?: string) =>
  replaceHeld(passkey, { id, key, token: await fingerprint(login), passkey })
export const dropKey = (passkey?: string) => replaceHeld(passkey)
export const dropKeys = () => db.settings.delete(KEYS)

// After logging in to Discogs again: the new sign-in, locked and ready to send for each key that hasn't sent it
export async function newerLogins(login: Login) {
  const token = await fingerprint(login)
  const old = (await heldKeys()).filter((h) => h.token !== token)
  return Promise.all(
    old.map(async ({ id, key, passkey }) => ({
      id,
      passkey,
      login: await lockLogin(key, login),
      sent: () => holdKey(id, key, login, passkey),
    })),
  )
}
