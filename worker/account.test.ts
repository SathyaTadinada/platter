// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Authenticator } from '../tests/authenticator'
import { testDB } from '../tests/d1'
import { accountById, discogsSignIn, link, listDevices, removeDevice, removePassword, renameDevice, waysIn } from './account'
import { clearWaysIn, deleteMember, members, requireAdmin, setBadge } from './admin'
import { Busy, confirm, IDENTITY, type Browse } from './confirm'
import { replaceLogin } from './keptLogin'
import {
  keepWithPasskey,
  listPasskeys,
  register,
  registerOptions,
  relyingParty,
  removePasskey,
  renamePasskey,
  signInOptions,
  signInWithPasskey,
  CHALLENGE_TTL,
} from './passkeys'
import { setPassword, signIn } from './password'
import { deviceAccount, forget, sha256 } from './sync'

const ME = { id: 42, username: 'Tadinada' }
const YOU = { id: 7, username: 'someone' }

async function account(db: ReturnType<typeof testDB>, who = ME) {
  const { device } = await discogsSignIn(db, who, true, 1000, { name: 'Safari on iPhone', kind: 'phone' })
  return { device: device!, id: await deviceAccount(db, device!, 1000) }
}

// What Discogs answers through the browser, and what the browser was asked
function discogs(status: number, body: unknown) {
  const asked: { url: string; headers: Record<string, string> }[] = []
  const browse: Browse = async (url, headers) => {
    asked.push({ url, headers })
    return { status, body: typeof body === 'string' ? body : JSON.stringify(body) }
  }
  return { browse, asked }
}

describe('confirming a Discogs login', () => {
  it('reads who a personal token belongs to', async () => {
    const { browse, asked } = discogs(200, { id: 42, username: 'Tadinada', resource_url: '…' })
    expect(await confirm({ token: 'abc' }, browse, 'key', 'secret')).toEqual(ME)
    expect(asked).toEqual([{ url: IDENTITY, headers: { Authorization: 'Discogs token=abc' } }])
  })

  it('signs an OAuth login with the app key', async () => {
    const { browse, asked } = discogs(200, ME)
    await confirm({ token: 'tok', tokenSecret: 'token-secret' }, browse, 'key', 'app-secret')
    const auth = asked[0].headers.Authorization
    expect(auth).toMatch(/^OAuth /)
    expect(auth).toContain('oauth_token="tok"')
    expect(auth).toContain('oauth_consumer_key="key"')
    expect(auth).not.toMatch(/token-secret|app-secret/)
  })

  it('says so when Discogs turns the login down', async () => {
    const { browse } = discogs(401, { message: 'You must authenticate to access this resource.' })
    await expect(confirm({ token: 'bad' }, browse, 'k', 's')).rejects.toMatchObject({ status: 401 })
  })

  it("says it can't check now when the browsers are busy or the day's time is used up", async () => {
    const busy: Browse = async () => {
      throw new Busy()
    }
    await expect(confirm({ token: 'abc' }, busy, 'k', 's')).rejects.toMatchObject({ status: 503 })
    await expect(confirm({ token: 'abc' }, discogs(429, {}).browse, 'k', 's')).rejects.toMatchObject({ status: 503 })
    await expect(confirm({ token: 'abc' }, discogs(200, '<html>').browse, 'k', 's')).rejects.toMatchObject({ status: 503 })
  })
})

describe('the Platter account', () => {
  it("doesn't make an account unless asked", async () => {
    const db = testDB()
    expect(await discogsSignIn(db, ME, false)).toEqual({ device: null, created: false })
    expect(await waysIn(db, ME.id)).toEqual({ exists: false, password: false, passkeys: false })
  })

  it('makes one per Discogs user, and lets the same login back in', async () => {
    const db = testDB()
    const first = await account(db)
    const again = await discogsSignIn(db, ME, true)
    expect(again.created).toBe(false)
    expect(await deviceAccount(db, again.device!)).toBe(first.id)
    expect((await accountById(db, first.id))?.name).toBe('tadinada')
  })

  it("never lets one Discogs user into another's account", async () => {
    const db = testDB()
    const mine = await account(db)
    expect((await discogsSignIn(db, YOU, false)).device).toBeNull()
    const yours = await account(db, YOU)
    expect(yours.id).not.toBe(mine.id)
  })

  it('follows a Discogs rename', async () => {
    const db = testDB()
    const { id } = await account(db)
    await discogsSignIn(db, { id: 42, username: 'NewName' }, false)
    expect((await accountById(db, id))?.name).toBe('newname')
  })

  it('ties an older account to its Discogs user once, and only to a free one', async () => {
    const db = testDB()
    await db
      .prepare("INSERT INTO accounts (id, name, proof, created_at) VALUES ('old', 'tadinada', ?1, 0)")
      .bind(await sha256('p'.repeat(64)))
      .run()
    await link(db, 'old', ME)
    expect((await accountById(db, 'old'))?.discogsId).toBe(42)
    await expect(link(db, 'old', YOU)).rejects.toMatchObject({ status: 409 })
    // now found by Discogs login, and the password goes by Discogs ID
    expect(await deviceAccount(db, (await discogsSignIn(db, ME, false)).device!)).toBe('old')
    expect(await deviceAccount(db, (await signIn({ DB: db }, { discogsId: 42, name: 'tadinada' }, 'p'.repeat(64))).device)).toBe('old')

    await db.prepare("INSERT INTO accounts (id, name, proof, created_at) VALUES ('old2', 'tadinada', 'x', 0)").run()
    await expect(link(db, 'old2', ME)).rejects.toMatchObject({ status: 409 })
  })

  it('only drops the password once Discogs can get them back in', async () => {
    const db = testDB()
    await db.prepare("INSERT INTO accounts (id, name, proof, created_at) VALUES ('old', 'tadinada', 'x', 0)").run()
    await expect(removePassword(db, 'old')).rejects.toMatchObject({ status: 409 })
    const { id } = await account(db)
    await setPassword({ DB: db }, id, 'a'.repeat(64))
    await removePassword(db, id)
    expect((await accountById(db, id))?.password).toBe(false)
  })
})

describe('devices', () => {
  it('lists them with this one marked, and signs another out', async () => {
    const db = testDB()
    const phone = await account(db)
    const laptop = await discogsSignIn(db, ME, false, 2000, { name: 'Chrome on Mac', kind: 'computer' })
    const list = await listDevices(db, phone.id, await sha256(laptop.device!))
    expect(list.map((d) => [d.name, d.current])).toEqual([
      ['Chrome on Mac', true],
      ['Safari on iPhone', false],
    ])
    await removeDevice(db, phone.id, list[1].id)
    await expect(deviceAccount(db, phone.device)).rejects.toMatchObject({ status: 401 })
  })

  it('renames one, and leaves its kind alone', async () => {
    const db = testDB()
    const { id, device } = await account(db)
    const [mine] = await listDevices(db, id, await sha256(device))
    await renameDevice(db, id, mine.id, '  Kitchen iPad  ')
    const [renamed] = await listDevices(db, id, await sha256(device))
    expect(renamed.name).toBe('Kitchen iPad')
    expect(renamed.kind).toBe('phone')
    await expect(renameDevice(db, id, mine.id, '   ')).rejects.toMatchObject({ status: 400 })
  })

  it("can't rename or sign out someone else's device", async () => {
    const db = testDB()
    const mine = await account(db)
    const yours = await account(db, YOU)
    const [theirs] = await listDevices(db, yours.id, '')
    await renameDevice(db, mine.id, theirs.id, 'Mine now')
    expect((await listDevices(db, yours.id, ''))[0].name).toBe('Safari on iPhone')
    await removeDevice(db, mine.id, theirs.id)
    expect(await deviceAccount(db, yours.device)).toBe(yours.id)
  })
})

describe('passkeys', () => {
  const SITE = 'https://platter.tadinada.com'
  const rp = relyingParty(SITE, SITE)

  async function withPasskey(db: ReturnType<typeof testDB>, who = ME) {
    const acc = await account(db, who)
    const key = new Authenticator(rp.origin)
    const { id, options } = await registerOptions(db, acc.id, rp, 1000)
    await register(db, acc.id, rp, id, key.register(options), 'iPhone', 1000)
    return { ...acc, key }
  }

  it('only work on the site and localhost', () => {
    expect(rp.id).toBe('platter.tadinada.com')
    expect(relyingParty('https://records.example.com', 'https://records.example.com/').id).toBe('records.example.com')
    expect(relyingParty('http://localhost:5173', SITE).id).toBe('localhost')
    expect(() => relyingParty('https://x-platter.tadinada.workers.dev', SITE)).toThrow()
    expect(() => relyingParty('http://127.0.0.1:5173', SITE)).toThrow()
    expect(() => relyingParty(SITE, undefined)).toThrow()
  })

  it('adds one, then signs a new device in with it', async () => {
    const db = testDB()
    const { id, key } = await withPasskey(db)
    expect((await listPasskeys(db, id)).map((p) => p.name)).toEqual(['iPhone'])
    expect(await waysIn(db, ME.id)).toMatchObject({ passkeys: true })

    const ch = await signInOptions(db, rp, ME.id, 2000)
    expect(ch.options.allowCredentials?.map((c) => c.id)).toEqual([key.id])
    const r = await signInWithPasskey({ DB: db }, rp, ch.id, key.signIn(ch.options), 2000, { name: 'Firefox on Linux', kind: 'computer' })
    expect(r.name).toBe('tadinada')
    expect(await deviceAccount(db, r.device)).toBe(id)
  })

  it("won't sign in to one account with another's passkey", async () => {
    const db = testDB()
    const { key: yours } = await withPasskey(db, YOU)
    await withPasskey(db)
    const ch = await signInOptions(db, rp, ME.id)
    await expect(signInWithPasskey({ DB: db }, rp, ch.id, yours.signIn(ch.options))).rejects.toMatchObject({ status: 401 })
  })

  it('takes each challenge once, and not after 5 minutes', async () => {
    const db = testDB()
    const { key } = await withPasskey(db)
    const ch = await signInOptions(db, rp, ME.id, 0)
    await expect(signInWithPasskey({ DB: db }, rp, ch.id, key.signIn(ch.options), CHALLENGE_TTL + 1)).rejects.toMatchObject({ status: 410 })
    const again = await signInOptions(db, rp, ME.id, 0)
    const response = key.signIn(again.options)
    await signInWithPasskey({ DB: db }, rp, again.id, response, 1)
    await expect(signInWithPasskey({ DB: db }, rp, again.id, response, 2)).rejects.toMatchObject({ status: 410 })
  })

  it('turns away a response made for another site or a forged signature', async () => {
    const db = testDB()
    const { key } = await withPasskey(db)
    const local = relyingParty('http://localhost:5173', SITE)
    const ch = await signInOptions(db, rp, ME.id)
    await expect(signInWithPasskey({ DB: db }, local, ch.id, key.signIn(ch.options))).rejects.toMatchObject({ status: 401 })

    const ch2 = await signInOptions(db, rp, ME.id)
    const forged = key.signIn(ch2.options)
    forged.response.signature = forged.response.signature.slice(0, -4) + 'AAAA'
    await expect(signInWithPasskey({ DB: db }, rp, ch2.id, forged)).rejects.toMatchObject({ status: 401 })
  })

  describe('with nothing else', () => {
    const KEPT = { id: 'one', key: 'bG9ja2Vk', login: 'c2VjcmV0' }
    async function keeping() {
      const env = { DB: testDB(), SYNC_KEY: btoa('k'.repeat(32)) }
      const mine = await withPasskey(env.DB)
      await keepWithPasskey(env, mine.id, mine.key.id, KEPT)
      const enter = async (key = mine.key) => {
        const ch = await signInOptions(env.DB, rp)
        expect(ch.options.allowCredentials).toBeUndefined()
        return signInWithPasskey(env, rp, ch.id, key.signIn(ch.options))
      }
      const devices = async () => (await env.DB.prepare('SELECT token FROM devices').all()).results.length
      return { env, ...mine, enter, devices }
    }

    it('finds the account by the passkey and gives back what it locked', async () => {
      const { env, id, key, enter } = await keeping()
      expect(JSON.stringify(await env.DB.prepare('SELECT * FROM passkeys').all())).not.toContain(KEPT.key)
      expect((await listPasskeys(env.DB, id))[0].alone).toBe(true)
      const r = await enter()
      expect(r).toMatchObject({ name: 'tadinada', discogsId: ME.id, login: KEPT })
      expect(await deviceAccount(env.DB, r.device)).toBe(id)
      // a browser with its own Discogs login doesn't get it
      const ch = await signInOptions(env.DB, rp, ME.id)
      expect((await signInWithPasskey(env, rp, ch.id, key.signIn(ch.options))).login).toBeNull()
    })

    it('adds no device for a passkey that keeps nothing, is gone, or skipped the face, fingerprint, or PIN', async () => {
      const { env, id, key, enter, devices } = await keeping()
      const ch = await signInOptions(env.DB, rp)
      await expect(signInWithPasskey(env, rp, ch.id, key.signIn(ch.options, false))).rejects.toMatchObject({ status: 401 })
      await keepWithPasskey(env, id, key.id, null)
      await expect(enter()).rejects.toMatchObject({ status: 409 })
      await removePasskey(env.DB, id, key.id)
      await expect(enter()).rejects.toMatchObject({ status: 401 })
      expect(await devices()).toBe(1)
    })

    it('only its own account can change what it keeps, and a newer sign-in needs its current key', async () => {
      const { env, id, key, enter } = await keeping()
      const you = await account(env.DB, YOU)
      await expect(keepWithPasskey(env, you.id, key.id, KEPT)).rejects.toMatchObject({ status: 404 })
      await expect(replaceLogin(env, you.id, 'one', 'bmV3ZXI=', key.id)).rejects.toMatchObject({ status: 409 })
      await expect(replaceLogin(env, id, 'old', 'bmV3ZXI=', key.id)).rejects.toMatchObject({ status: 409 })
      await replaceLogin(env, id, 'one', 'bmV3ZXI=', key.id)
      expect((await enter()).login).toEqual({ ...KEPT, login: 'bmV3ZXI=' })
    })
  })

  it('renames and removes them, and goes with the account', async () => {
    const db = testDB()
    const { id, key } = await withPasskey(db)
    await renamePasskey(db, id, key.id, '  Work laptop ')
    expect((await listPasskeys(db, id))[0].name).toBe('Work laptop')
    await removePasskey(db, id, key.id)
    expect(await listPasskeys(db, id)).toEqual([])

    const other = await withPasskey(db, YOU)
    await forget(db, other.id)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM passkeys').first()).toEqual({ n: 0 })
  })
})

describe('admin', () => {
  async function admin(db: ReturnType<typeof testDB>) {
    const acc = await account(db)
    await db.prepare('UPDATE accounts SET admin = 1 WHERE id = ?1').bind(acc.id).run()
    return acc
  }

  it('is refused for everyone else', async () => {
    const db = testDB()
    const { id } = await account(db, YOU)
    await expect(requireAdmin(db, id)).rejects.toMatchObject({ status: 403 })
  })

  it('lists members, gives badges, clears ways in, and deletes', async () => {
    const db = testDB()
    const me = await admin(db)
    await requireAdmin(db, me.id)
    const you = await account(db, YOU)
    await setPassword({ DB: db }, you.id, 'b'.repeat(64))

    expect((await members(db)).map((m) => [m.name, m.admin, m.devices, m.password])).toEqual([
      ['tadinada', true, 1, false],
      ['someone', false, 1, true],
    ])
    expect(await setBadge(db, you.id, 'early', true)).toEqual(['early'])
    expect(await setBadge(db, you.id, 'early', true)).toEqual(['early'])
    expect(await setBadge(db, you.id, 'early', false)).toEqual([])

    await clearWaysIn(db, you.id)
    await expect(deviceAccount(db, you.device)).rejects.toMatchObject({ status: 401 })
    expect(await waysIn(db, YOU.id)).toEqual({ exists: true, password: false, passkeys: false })
    // Discogs still gets them back in
    expect(await deviceAccount(db, (await discogsSignIn(db, YOU, false)).device!)).toBe(you.id)

    // without Discogs there'd be no way back in
    await db.prepare('UPDATE accounts SET discogs_id = NULL WHERE id = ?1').bind(you.id).run()
    await setPassword({ DB: db }, you.id, 'b'.repeat(64))
    await expect(clearWaysIn(db, you.id)).rejects.toMatchObject({ status: 409 })
    expect((await members(db)).find((m) => m.id === you.id)).toMatchObject({ password: true, devices: 1 })

    await deleteMember(db, you.id)
    expect(await waysIn(db, YOU.id)).toMatchObject({ exists: false })
  })
})
