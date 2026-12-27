import { DiscogsClient, DiscogsError } from '../api/discogs/client'
import { getIdentity } from '../api/discogs/endpoints'
import { loadSession, oauthAuth, saveSession, tokenAuth, wipeLocalData } from '../auth/auth'
import { db, type Session } from '../db/db'
import { cloudApi, cloudEntry, enter, proofFor } from './cloud'
import { holdKey, openLogin } from './keptLogin'

const pending = { username: '', id: 0 }

// Both paths check the credentials with /oauth/identity before saving anything. Signing in
// again after Discogs stopped accepting the old sign-in keeps what's on the device, unless
// it's a different account.
async function save(s: Omit<Session, 'id'>): Promise<Session> {
  const before = await loadSession()
  if (before && before.username !== s.username) await wipeLocalData()
  return saveSession(s)
}

export async function signInWithToken(token: string): Promise<Session> {
  const me = await getIdentity(new DiscogsClient(tokenAuth(token, pending)))
  return save({ kind: 'token', token, username: me.username, userId: me.id })
}

// What to say when a token doesn't get in
export const tokenProblem = (e: unknown) =>
  e instanceof DiscogsError && e.status === 401 ? 'Discogs didn’t accept that token. Make sure you copied all of it.' : (e as Error).message

export async function signInWithOAuth(token: string, secret: string): Promise<Session> {
  const me = await getIdentity(new DiscogsClient(oauthAuth(token, secret, pending)))
  return save({ kind: 'oauth', token, secret, username: me.username, userId: me.id })
}

// With a Platter password and nothing else. The account keeps its Discogs sign-in, locked so only the password
// opens it, and this device ends up in both.
export async function signInWithPassword(username: string, password: string): Promise<Session> {
  const name = username.trim().toLowerCase()
  const { device, discogsId, login: kept } = await cloudEntry().signInAlone(name, await proofFor(name, password))
  try {
    const { login, key } = await openLogin(name, password, kept)
    const { token, tokenSecret } = login
    const me = await getIdentity(
      new DiscogsClient(tokenSecret === undefined ? tokenAuth(token, pending) : oauthAuth(token, tokenSecret, pending)),
    )
    if (me.id !== discogsId) throw new Error('That sign-in is for another Discogs account.')
    const session = await save({
      ...(tokenSecret === undefined ? { kind: 'token', token } : { kind: 'oauth', token, secret: tokenSecret }),
      username: me.username,
      userId: me.id,
    })
    await enter(me.username, device)
    await holdKey(kept.id, key, login)
    return session
  } catch (e) {
    // it isn't getting in, so it shouldn't show up as a device
    await cloudApi(device)
      .leave()
      .catch(() => {})
    if (e instanceof DiscogsError && e.status === 401)
      throw new Error('Discogs doesn’t accept your saved sign-in anymore. Log in with Discogs.', { cause: e })
    throw e
  }
}

// After Discogs turns down a request for your own data, whether the sign-in still works.
// It can stop working when access is revoked on Discogs, or after signing in elsewhere.
// A username changed on Discogs also looks like this, until the session catches up.
export async function checkSignIn(client: DiscogsClient, username: string): Promise<'ok' | 'expired' | { username: string }> {
  try {
    const me = await getIdentity(client)
    return me.username === username ? 'ok' : { username: me.username }
  } catch (e) {
    if (e instanceof DiscogsError && (e.status === 401 || e.status === 403)) return 'expired'
    throw e
  }
}

// After Discogs turns down a request: a sign-in that stopped working is marked so the app asks to
// log in again (keeping everything here), and a changed username just updates the session.
// Returns the new session, or null when the sign-in still works.
export async function recheckSession(client: DiscogsClient, session: Session): Promise<Session | null> {
  const check = await checkSignIn(client, session.username).catch(() => 'ok' as const)
  if (check === 'ok') return null
  const next = check === 'expired' ? { ...session, expired: true } : { ...session, username: check.username }
  // unless they signed out, or in again, while Discogs was answering
  return db.transaction('rw', db.session, async () => {
    const now = await db.session.get('current')
    if (now?.username !== session.username || now.token !== session.token) return null
    await db.session.put(next)
    return next
  })
}
