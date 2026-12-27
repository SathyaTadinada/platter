// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import { discogsSignIn } from './account'
import { block } from './follow'
import { cancelInvite, invite, leave, makeOwner, MAX_MEMBERS, publish, remove, respond, rows, setSharing, state } from './household'
import { deviceAccount, forget } from './sync'

type DBT = ReturnType<typeof testDB>

let nextId = 1
let now = Date.now()
async function person(db: DBT, username: string) {
  const { device } = await discogsSignIn(db, { id: nextId++, username }, true, 1000)
  return deviceAccount(db, device!, 1000)
}

async function join(db: DBT, from: string, account: string, username: string) {
  await invite(db, from, username, now++)
  await respond(db, account, (await state(db, account)).invites[0].id, true, now++)
}

async function home() {
  const db = testDB()
  const [ana, ben, cat] = [await person(db, 'ana'), await person(db, 'ben'), await person(db, 'cat')]
  await join(db, ana, ben, 'ben')
  return { db, ana, ben, cat }
}

const names = async (db: DBT, who: string) => (await state(db, who)).members.map((m) => m.username)
const left = async (db: DBT, table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n

describe('joining a household', () => {
  it('takes an invitation and a yes', async () => {
    const db = testDB()
    const [ana, ben, cat] = [await person(db, 'ana'), await person(db, 'ben'), await person(db, 'cat')]
    await invite(db, ana, 'Ben')
    expect((await state(db, ana)).sent.map((s) => s.username)).toEqual(['ben'])
    const { members, invites } = await state(db, ben)
    expect(members).toEqual([])
    expect(invites[0]).toMatchObject({ username: 'ana', picture: null })
    // sent ahead for whoever's invited, who can't read it yet, and an invitation can't be used by anyone else
    await publish(db, ana, [{ key: '1', value: '{}' }])
    await expect(publish(db, ben, [{ key: '1', value: '{}' }])).rejects.toMatchObject({ status: 409 })
    await expect(rows(db, ben, 'ana', 0)).rejects.toMatchObject({ status: 404 })
    await expect(respond(db, cat, invites[0].id, true)).rejects.toMatchObject({ status: 404 })
    await respond(db, ben, invites[0].id, true)
    expect(await names(db, ben)).toEqual(['ana', 'ben'])
    expect((await state(db, ana)).sent).toEqual([])
    expect((await rows(db, ben, 'ana', 0)).rows).toEqual([{ key: '1', value: '{}' }])
  })

  it('leaves nothing behind when the only invitation is declined or taken back', async () => {
    const db = testDB()
    const [ana, ben] = [await person(db, 'ana'), await person(db, 'ben')]
    await invite(db, ana, 'ben')
    await publish(db, ana, [{ key: '1', value: '{}' }])
    await respond(db, ben, (await state(db, ben)).invites[0].id, false)
    expect(await left(db, 'household_members')).toBe(0)
    expect(await left(db, 'household_rows')).toBe(0)
    await invite(db, ana, 'ben')
    await cancelInvite(db, ana, 'ben')
    expect((await state(db, ben)).invites).toEqual([])
    expect(await left(db, 'household_members')).toBe(0)
  })

  it('takes back an invitation after two weeks, and the records waiting behind it', async () => {
    const db = testDB()
    const [ana, ben] = [await person(db, 'ana'), await person(db, 'ben')]
    const sent = Date.now()
    const days = (n: number) => sent + n * 24 * 60 * 60_000
    await invite(db, ana, 'ben', sent)
    await publish(db, ana, [{ key: '1', value: '{}' }])
    const [{ id }] = (await state(db, ben, days(13))).invites
    await expect(respond(db, ben, id, true, days(15))).rejects.toMatchObject({ status: 404 })
    for (const t of ['household_invites', 'household_members', 'household_rows']) expect(await left(db, t)).toBe(0)
  })

  it('is one household each, though one nobody has joined yet gives way', async () => {
    const { db, ana, ben, cat } = await home()
    await invite(db, cat, 'ben')
    await expect(respond(db, ben, (await state(db, ben)).invites[0].id, true)).rejects.toMatchObject({ status: 409 })
    // cat's own was only the invitation to ben
    await invite(db, ana, 'cat')
    await respond(db, cat, (await state(db, cat)).invites[0].id, true)
    expect(await names(db, cat)).toEqual(['ana', 'ben', 'cat'])
    expect((await state(db, ben)).invites).toEqual([])
  })

  it('counts invitations toward how many fit', async () => {
    const db = testDB()
    const ana = await person(db, 'ana')
    for (let i = 1; i < MAX_MEMBERS; i++) {
      await person(db, `p${i}`)
      await invite(db, ana, `p${i}`)
    }
    await person(db, 'late')
    await expect(invite(db, ana, 'late')).rejects.toMatchObject({ status: 409 })
    // asking someone again isn't one more
    await invite(db, ana, 'p1')
  })
})

describe('leaving a household', () => {
  it('takes your records with you, and ends a household of one', async () => {
    const { db, ana, ben, cat } = await home()
    await join(db, ana, cat, 'cat')
    await publish(db, ana, [{ key: '1', value: '{}' }])
    await publish(db, ben, [{ key: '2', value: '{}' }])
    await leave(db, ana)
    await expect(rows(db, ana, 'ben', 0)).rejects.toMatchObject({ status: 404 })
    await expect(rows(db, ben, 'ana', 0)).rejects.toMatchObject({ status: 404 })
    expect(await left(db, 'household_rows')).toBe(1)
    await leave(db, cat)
    expect(await names(db, ben)).toEqual([])
    expect(await left(db, 'household_rows')).toBe(0)
  })

  it('lets only whoever has been there longest remove someone', async () => {
    const { db, ana, ben, cat } = await home()
    await join(db, ana, cat, 'cat')
    await expect(remove(db, ben, 'cat')).rejects.toMatchObject({ status: 403 })
    await leave(db, ana)
    await remove(db, ben, 'cat')
    expect(await names(db, cat)).toEqual([])
  })

  it('can be handed to someone, and goes to the longest there if they leave', async () => {
    const { db, ana, ben, cat } = await home()
    await join(db, ana, cat, 'cat')
    await expect(makeOwner(db, ben, 'ben')).rejects.toMatchObject({ status: 403 })
    await makeOwner(db, ana, 'cat')
    expect(await names(db, ben)).toEqual(['cat', 'ana', 'ben'])
    await expect(remove(db, ana, 'ben')).rejects.toMatchObject({ status: 403 })
    await expect(makeOwner(db, ana, 'ana')).rejects.toMatchObject({ status: 403 })
    await makeOwner(db, cat, 'ben')
    expect(await names(db, cat)).toEqual(['ben', 'ana', 'cat'])
    await leave(db, ben)
    await remove(db, ana, 'cat')
    expect(await names(db, cat)).toEqual([])
  })

  it('hands an invitation on when whoever sent it leaves', async () => {
    const { db, ana, cat } = await home()
    await invite(db, ana, 'cat')
    await leave(db, ana)
    expect((await state(db, cat)).invites[0].username).toBe('ben')
    await respond(db, cat, (await state(db, cat)).invites[0].id, true)
    expect(await names(db, cat)).toEqual(['ben', 'cat'])
  })

  it('follows from blocking, and stops invitations either way', async () => {
    const { db, ana, ben, cat } = await home()
    await invite(db, ana, 'cat')
    await block(db, cat, 'ana')
    expect((await state(db, cat)).invites).toEqual([])
    await expect(invite(db, ana, 'cat')).rejects.toMatchObject({ status: 404 })
    await block(db, ben, 'ana')
    expect(await names(db, ben)).toEqual([])
    expect(await names(db, ana)).toEqual([])
  })

  it('keeps apart people who blocked each other, whoever does the inviting', async () => {
    const { db, ana, ben, cat } = await home()
    await block(db, ana, 'cat')
    await expect(invite(db, ben, 'cat')).rejects.toMatchObject({ status: 404 })

    // both invited before either joined, so there was nothing to take back
    const dan = await person(db, 'dan')
    await block(db, dan, 'cat')
    const eve = await person(db, 'eve')
    await invite(db, eve, 'cat')
    await invite(db, eve, 'dan')
    const invited = (await state(db, cat)).invites[0].id
    await respond(db, dan, invited, true)
    await expect(respond(db, cat, invited, true)).rejects.toMatchObject({ status: 404 })
    expect((await state(db, cat)).invites).toEqual([])
    expect((await names(db, eve)).sort()).toEqual(['dan', 'eve'])
  })

  it('follows from deleting the account', async () => {
    const { db, ana, ben } = await home()
    await setSharing(db, ben, { details: ['rating'], hiddenCrates: [3] })
    await publish(db, ben, [{ key: '2', value: '{}' }])
    await forget(db, ben)
    expect(await names(db, ana)).toEqual([])
    for (const t of ['household_members', 'household_rows', 'household_invites', 'household_sharing']) expect(await left(db, t)).toBe(0)
  })
})

describe('sharing a collection', () => {
  it('gives housemates what changed since they last asked, removals included', async () => {
    const { db, ana, ben } = await home()
    await publish(
      db,
      ana,
      [
        { key: '1', value: '{"a":1}' },
        { key: '2', value: '{"a":2}' },
      ],
      { picture: 'https://i.discogs.com/a.jpg' },
    )
    const first = await rows(db, ben, 'ana', 0)
    expect(first.rows.map((r) => r.key)).toEqual(['1', '2'])
    expect((await state(db, ben)).members[0]).toMatchObject({ records: 2, seq: first.seq, picture: 'https://i.discogs.com/a.jpg' })

    // another of ana's devices sending the same again changes nothing
    expect(await publish(db, ana, [{ key: '1', value: '{"a":1}' }])).toEqual({ saved: 0 })
    const again = await rows(db, ben, 'ana', first.seq)
    expect(again.rows).toEqual([])

    await publish(db, ana, [
      { key: '1', value: null },
      { key: '3', value: '{"a":3}' },
    ])
    expect((await rows(db, ben, 'ana', again.seq)).rows).toEqual([
      { key: '1', value: null },
      { key: '3', value: '{"a":3}' },
    ])
    expect((await state(db, ben)).members[0].records).toBe(2)
  })

  it('pages through a big collection without missing any', async () => {
    const { db, ana, ben } = await home()
    for (let p = 0; p < 6; p++) {
      await publish(
        db,
        ana,
        Array.from({ length: 200 }, (_, i) => ({ key: String(p * 200 + i), value: '{}' })),
      )
    }
    const seen = new Set<string>()
    let after = 0
    for (let more = true; more;) {
      const page = await rows(db, ben, 'ana', after)
      page.rows.forEach((r) => seen.add(r.key))
      after = page.seq
      more = page.more
    }
    expect(seen.size).toBe(1200)
  })
})
