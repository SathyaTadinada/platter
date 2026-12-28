// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import { accountById, discogsSignIn, removePassword } from './account'
import { clearWaysIn } from './admin'
import { replaceLogin } from './keptLogin'
import { keepWithPassword, setPassword, signIn, TRIES } from './password'
import { deviceAccount, sha256, type SyncEnv } from './sync'

const PW = 'a'.repeat(64)
const WRONG = 'b'.repeat(64)
const KEPT = { id: 'one', key: 'bG9ja2Vk', login: 'c2VjcmV0' }
const DAY = 24 * 60 * 60 * 1000
const ME = { name: 'tadinada', alone: true }

async function setup(login: unknown = KEPT) {
  const env: SyncEnv = { DB: testDB(), SYNC_KEY: btoa('k'.repeat(32)) }
  const { device } = await discogsSignIn(env.DB, { id: 42, username: 'tadinada' }, true)
  const id = await deviceAccount(env.DB, device!)
  await setPassword(env, id, PW, login)
  const row = () => env.DB.prepare('SELECT * FROM accounts WHERE id = ?1').bind(id).first<Record<string, unknown>>()
  const devices = async () => (await env.DB.prepare('SELECT token FROM devices').all()).results.length
  return { env, id, row, devices }
}

describe('signing in with only a password', () => {
  it('gives the kept sign-in to the right password, and nothing to a wrong one', async () => {
    const { env, id, devices } = await setup()
    await expect(signIn(env, ME, WRONG)).rejects.toMatchObject({ status: 401 })
    await expect(signIn(env, { name: 'nobody', alone: true }, PW)).rejects.toMatchObject({ status: 401 })
    expect(await devices()).toBe(1)
    const r = await signIn(env, ME, PW)
    expect(r).toMatchObject({ discogsId: 42, login: KEPT })
    expect(await deviceAccount(env.DB, r.device)).toBe(id)
  })

  it('adds no device when nothing is kept, and never sends it to a browser that has its own login', async () => {
    const { env, devices } = await setup(null)
    await expect(signIn(env, ME, PW)).rejects.toMatchObject({ status: 409 })
    expect(await devices()).toBe(1)
    const kept = await setup()
    expect((await signIn(kept.env, { discogsId: 42, name: 'tadinada' }, PW)).login).toBeNull()
  })

  it('stops after a day’s worth of wrong passwords, even for the right one, until the next day', async () => {
    const { env } = await setup()
    await Promise.all(Array.from({ length: TRIES }, () => signIn(env, ME, WRONG, DAY).catch(() => {})))
    await expect(signIn(env, ME, PW, DAY)).rejects.toMatchObject({ status: 423 })
    await expect(signIn(env, { discogsId: 42, name: 'tadinada' }, PW, DAY)).rejects.toMatchObject({ status: 423 })
    expect((await signIn(env, ME, PW, 2 * DAY)).login).toEqual(KEPT)
  })

  it('keeps nothing in the database that a password could be guessed from, or read', async () => {
    const { env, id, row } = await setup()
    const seen = JSON.stringify(await row())
    expect(seen).not.toContain(await sha256(PW))
    expect(seen).not.toContain(KEPT.key)
    expect(seen).not.toContain(KEPT.login)
    // one saved before is brought up to date the next time it's used
    await env.DB.prepare('UPDATE accounts SET proof = ?2 WHERE id = ?1')
      .bind(id, await sha256(PW))
      .run()
    await signIn(env, ME, PW)
    expect((await row())!.proof).toMatch(/^mac1:/)
    await signIn(env, ME, PW)
  })

  it('drops the kept sign-in with the password it was locked with', async () => {
    const gone = async (change: (env: SyncEnv, id: string) => Promise<unknown>) => {
      const { env, id, row } = await setup()
      expect((await accountById(env.DB, id))!.alone).toBe(true)
      await change(env, id)
      expect((await row())!.kept_login).toBeNull()
    }
    await gone((env, id) => setPassword(env, id, WRONG))
    await gone((env, id) => removePassword(env.DB, id))
    await gone((env, id) => clearWaysIn(env.DB, id))
  })

  it('can be turned on for a password already set, but only by typing it, and off without', async () => {
    const { env, id } = await setup(null)
    await expect(keepWithPassword(env, id, KEPT, WRONG)).rejects.toMatchObject({ status: 401 })
    expect((await accountById(env.DB, id))!.alone).toBe(false)
    await keepWithPassword(env, id, KEPT, PW)
    expect((await signIn(env, ME, PW)).login).toEqual(KEPT)
    await keepWithPassword(env, id, null, null)
    await expect(signIn(env, ME, PW)).rejects.toMatchObject({ status: 409 })
    for (let i = 0; i < TRIES; i++) await keepWithPassword(env, id, KEPT, WRONG, DAY).catch(() => {})
    await expect(keepWithPassword(env, id, KEPT, PW, DAY)).rejects.toMatchObject({ status: 423 })
  })

  it('takes a newer sign-in only from a device with the current key', async () => {
    const { env, id } = await setup()
    await replaceLogin(env, id, 'one', 'bmV3ZXI=')
    expect((await signIn(env, ME, PW)).login).toEqual({ ...KEPT, login: 'bmV3ZXI=' })
    await setPassword(env, id, PW, { ...KEPT, id: 'two' })
    await expect(replaceLogin(env, id, 'one', 'b2xk')).rejects.toMatchObject({ status: 409 })
    expect((await signIn(env, ME, PW)).login).toEqual({ ...KEPT, id: 'two' })
  })
})
