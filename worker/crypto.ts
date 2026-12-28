import { SyncError, type SyncEnv } from './shared'

const text = new TextEncoder()

export const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
export const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
export const b64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export const newId = () => b64url(random(16))

export const sha256 = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(s))))

async function hmac(hash: 'SHA-1' | 'SHA-256', key: Uint8Array<ArrayBuffer>, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, text.encode(data)))
}
export const hmacSha1 = async (key: string, data: string) => b64(await hmac('SHA-1', text.encode(key), data))
export const hmacSha256 = async (key: string, data: string) => hex(await hmac('SHA-256', unb64(key), data))

// ---- secrets, encrypted with the server's key ----

async function aesKey(env: SyncEnv): Promise<CryptoKey> {
  if (!env.SYNC_KEY) throw new SyncError(500, 'Sync key missing')
  return crypto.subtle.importKey('raw', unb64(env.SYNC_KEY), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function seal(env: SyncEnv, plain: string): Promise<string> {
  const iv = random(12)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), text.encode(plain)))
  return 'enc1:' + b64(new Uint8Array([...iv, ...ct]))
}

export async function unseal(env: SyncEnv, stored: string): Promise<string> {
  if (!stored.startsWith('enc1:')) return stored
  const all = unb64(stored.slice(5))
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await aesKey(env), all.slice(12))
  return new TextDecoder().decode(plain)
}
