import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeAuth, json, routeFetch } from '../../tests/helpers'
import { DiscogsClient } from '../api/discogs/client'
import { saveSession } from '../auth/auth'
import { db } from '../db/db'
import { addPasskey, changePassword, deviceFor, refreshLogin } from './cloud'
import { cloudApi } from './cloudApi'
import { checkSignIn, signInWithPasskey, signInWithPassword, signInWithToken } from './signIn'

const client = (identity: () => Response) => new DiscogsClient(fakeAuth, routeFetch([['/oauth/identity', identity]]).fn)

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('checkSignIn', () => {
  it('tells an expired sign-in from a working one', async () => {
    expect(
      await checkSignIn(
        client(() => json({ message: 'You must authenticate to access this resource.' }, 401)),
        'me',
      ),
    ).toBe('expired')
    expect(
      await checkSignIn(
        client(() => json({ id: 1, username: 'me' })),
        'me',
      ),
    ).toBe('ok')
  })

  it('notices a username changed on Discogs', async () => {
    expect(
      await checkSignIn(
        client(() => json({ id: 1, username: 'new-me' })),
        'me',
      ),
    ).toEqual({ username: 'new-me' })
  })
})

describe('signing in again', () => {
  const identity = (username: string) => routeFetch([['/oauth/identity', () => json({ id: 1, username })]]).fn

  it('keeps what is on the device for the same account, and clears it for another', async () => {
    const realFetch = globalThis.fetch
    try {
      await saveSession({ kind: 'token', token: 'old', username: 'me', userId: 1, expired: true })
      await db.plays.add({ instanceId: 1, releaseId: 1, at: 1, before: {} })

      globalThis.fetch = identity('me')
      const again = await signInWithToken('new')
      expect(again).toMatchObject({ username: 'me', token: 'new' })
      expect(again.expired).toBeUndefined()
      expect(await db.plays.count()).toBe(1)

      globalThis.fetch = identity('someone-else')
      await signInWithToken('theirs')
      expect(await db.plays.count()).toBe(0)
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

// what the browser asks passkeys for. Each gives its own secret, unless it can't.
const passkey = vi.hoisted(() => ({ id: 'key-1', secret: null as Uint8Array | null }))
vi.mock('@simplewebauthn/browser', () => {
  const answer = async () => ({
    id: passkey.id,
    clientExtensionResults: { prf: { enabled: Boolean(passkey.secret), results: { first: passkey.secret ?? undefined } } },
  })
  return { browserSupportsWebAuthn: () => true, startRegistration: answer, startAuthentication: answer }
})

describe('signing in with only a Platter account', () => {
  afterEach(() => vi.unstubAllGlobals())

  // what the server was sent, and gives back
  function server(identity = () => json({ id: 7, username: 'Me' })) {
    const sent: string[] = []
    let proof = ''
    let login: { id: string; key: string; login: string } | undefined
    let byPasskey: typeof login | null
    let left = 0
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('/oauth/identity')) return identity()
      if (url === '/api/sign') return json({ headers: ['OAuth signed'] })
      const body = String(init?.body)
      const b = JSON.parse(body)
      const action = String(url).split('/').pop()
      sent.push(body)
      if (action === 'password') [proof, login] = [b.proof, b.login]
      if (action === 'passkey-options' || action === 'passkey-signin-options') return json({ id: 'challenge', options: {} })
      if (action === 'passkey-register') return json({ id: b.response.id })
      if (action === 'passkey-login') byPasskey = b.login
      if (action === 'passkey-signin') return byPasskey ? json({ device: 'new', discogsId: 7, login: byPasskey }) : json({}, 409)
      if (action === 'login-replace' && b.passkey) byPasskey = { ...byPasskey!, login: b.login }
      else if (action === 'login-replace') login = { ...login!, login: b.login }
      if (action === 'leave') left++
      if (action === 'signin') return b.proof === proof ? json({ device: 'new', discogsId: 7, login }) : json({}, 401)
      return json({ ok: true })
    })
    return { sent, left: () => left }
  }
  const LOGIN = { token: 'discogs-token', tokenSecret: 'discogs-secret' }

  it('gets a new device all the way in, and never sends the password or a readable sign-in', async () => {
    const { sent } = server()
    await changePassword(cloudApi('old'), 'Me', 'correct horse battery', LOGIN)
    await db.delete()
    await db.open()

    await expect(signInWithPassword('me', 'wrong horse battery')).rejects.toMatchObject({ status: 401 })
    expect(await db.session.count()).toBe(0)
    expect(await signInWithPassword(' ME ', 'correct horse battery')).toMatchObject({
      kind: 'oauth',
      token: LOGIN.token,
      secret: LOGIN.tokenSecret,
      username: 'Me',
      userId: 7,
    })
    expect(deviceFor('Me')?.device).toBe('new')
    for (const text of ['correct horse', LOGIN.token, LOGIN.tokenSecret]) expect(sent.join()).not.toContain(text)
  })

  it('keeps a newer Discogs login under the same password, without asking for it', async () => {
    const { sent } = server()
    const api = cloudApi('old')
    await changePassword(api, 'Me', 'correct horse battery', LOGIN)
    const before = sent.length
    await refreshLogin(api, LOGIN)
    expect(sent.length).toBe(before)
    await refreshLogin(api, { token: 'personal-token' })
    expect(await signInWithPassword('me', 'correct horse battery')).toMatchObject({ kind: 'token', token: 'personal-token' })
  })

  it('leaves nothing behind when Discogs turns the kept sign-in down, or it’s someone else’s', async () => {
    for (const identity of [() => json({}, 401), () => json({ id: 8, username: 'other' })]) {
      const { left } = server(identity)
      await changePassword(cloudApi('old'), 'Me', 'correct horse battery', LOGIN)
      await expect(signInWithPassword('me', 'correct horse battery')).rejects.toThrow(/sign-in/)
      expect(await db.session.count()).toBe(0)
      expect(left()).toBe(1)
    }
  })

  it('does the same with a passkey, whose secret never leaves the browser', async () => {
    const { sent } = server()
    passkey.secret = new Uint8Array(32).fill(7)
    const api = cloudApi('old')
    await changePassword(api, 'Me', 'correct horse battery', LOGIN)
    expect(await addPasskey(api, LOGIN)).toBe(true)
    // a newer Discogs login reaches both
    await refreshLogin(api, { token: 'personal-token' })
    await db.delete()
    await db.open()

    expect(await signInWithPasskey()).toMatchObject({ kind: 'token', token: 'personal-token', username: 'Me', userId: 7 })
    expect(await signInWithPassword('me', 'correct horse battery')).toMatchObject({ token: 'personal-token' })
    // with its quotes, since random encrypted text has those three letters now and then
    for (const text of ['"prf"', '7,7,7', '"0":7', LOGIN.token, 'personal-token']) expect(sent.join()).not.toContain(text)

    passkey.secret = new Uint8Array(32).fill(8)
    await expect(signInWithPasskey()).rejects.toThrow(/couldn’t be opened/)
  })

  it('adds a passkey that can’t lock anything as a backup, and signs in nothing with it', async () => {
    const { sent } = server()
    passkey.secret = null
    expect(await addPasskey(cloudApi('old'), LOGIN)).toBe(false)
    await expect(signInWithPasskey()).rejects.toThrow(/Log in with Discogs/)
    expect(sent.some((body) => body.includes('"login"'))).toBe(false)
    expect(await db.session.count()).toBe(0)
  })
})
