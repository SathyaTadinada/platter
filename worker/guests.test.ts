import { expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import { discogsSignIn, forget } from './account'
import { deviceAccount, leave } from './devices'
import { addRecords, answer, ask, end, printed, records, replacePrinted, requests, start, state, unask } from './guests'
import { count } from './shared'
import { clearExpired } from './visitor'

const HOUR = 60 * 60_000
const ana = 'a'.repeat(43)
const ben = 'b'.repeat(43)
const record = (id: number) => ({ id, title: `Record ${id}`, artist: 'Someone' })

async function session() {
  const db = testDB()
  const { device } = await discogsSignIn(db, { id: 42, username: 'sam' }, true, 1000)
  const account = await deviceAccount(db, device!, 1000)
  const { code } = await start(db, account, device!)
  await addRecords(db, account, device!, 0, [record(1), record(2), record(3)], false)
  await addRecords(db, account, device!, 1, [record(4), record(5)], true)
  return { db, account, device: device!, code }
}

it('lets a guest look through the records and ask for one, which the device that opened it answers', async () => {
  const { db, account, device, code } = await session()
  expect(await records(db, code, ana, 0)).toMatchObject({ records: [{ id: 1 }, { id: 2 }, { id: 3 }], more: true, asked: [] })
  expect(await records(db, code, ana, 1)).toMatchObject({ records: [{ id: 4 }, { id: 5 }], more: false })

  await ask(db, code, ana, 5)
  await expect(ask(db, code, ben, 5)).rejects.toMatchObject({ status: 409 })
  await ask(db, code, ben, 1)
  await unask(db, code, ana, 1) // not theirs to take back
  expect((await requests(db, account, device)).waiting.sort()).toEqual([1, 5])

  await answer(db, account, device, 5, 'played')
  await answer(db, account, device, 1, 'dismissed')
  expect((await requests(db, account, device)).waiting).toEqual([])
  expect((await state(db, code, ana)).asked).toEqual([
    { record: 1, state: 'dismissed', mine: false },
    { record: 5, state: 'played', mine: true },
  ])
})

it('only sends guests what they need to pick', async () => {
  const { db, account, device, code } = await session()
  await addRecords(db, account, device, 0, [{ ...record(1), notes: 'from my ex', price: 20 }], true)
  expect((await records(db, code, ana, 0)).records).toEqual([record(1)])
})

it('limits what a guest can ask for', async () => {
  const { db, code } = await session()
  await expect(ask(db, code, ana, 99)).rejects.toMatchObject({ status: 400 })
  for (const id of [1, 2, 3]) await ask(db, code, ana, id)
  await expect(ask(db, code, ana, 4)).rejects.toMatchObject({ status: 422 })
  await unask(db, code, ana, 1)
  await ask(db, code, ana, 4)
})

it('ends when it’s closed, runs out, is opened again, or its device leaves, and takes everything with it', async () => {
  const left = async (db: Awaited<ReturnType<typeof session>>['db']) =>
    count(
      db,
      'SELECT (SELECT COUNT(*) FROM guest_sessions) + (SELECT COUNT(*) FROM guest_records) + (SELECT COUNT(*) FROM guest_requests) AS n',
    )
  for (const over of [
    ({ db, account, device }) => end(db, account, device),
    ({ db }) => clearExpired(db, Date.now() + 5 * HOUR),
    ({ db, device }) => leave(db, device),
  ] satisfies ((s: Awaited<ReturnType<typeof session>>) => Promise<unknown>)[]) {
    const s = await session()
    await ask(s.db, s.code, ana, 1)
    await expect(state(s.db, s.code, ana, Date.now() + 5 * HOUR)).rejects.toMatchObject({ status: 404 })
    await over(s)
    await expect(state(s.db, s.code, ana)).rejects.toMatchObject({ status: 404 })
    expect(await left(s.db)).toBe(0)
  }
  const s = await session()
  const again = await start(s.db, s.account, s.device)
  await addRecords(s.db, s.account, s.device, 0, [record(1)], true)
  await expect(state(s.db, s.code, ana)).rejects.toMatchObject({ status: 404 })
  expect((await state(s.db, again.code, ana)).asked).toEqual([])
})

it('has a printed code that gets into each session, until it’s replaced', async () => {
  const { db, account, device } = await session()
  const env = { DB: db, SYNC_KEY: btoa('k'.repeat(32)) }
  const { code } = await printed(env, account)
  expect(await printed(env, account)).toEqual({ code })
  await ask(db, code, ana, 1)
  expect((await requests(db, account, device)).waiting).toEqual([1])

  // closed isn't the same as gone, and nobody gets in while the records are still on their way
  await end(db, account, device)
  await expect(state(db, code, ana)).rejects.toMatchObject({ status: 412 })
  await start(db, account, device)
  await addRecords(db, account, device, 0, [record(7)], false)
  await expect(records(db, code, ana, 0)).rejects.toMatchObject({ status: 412 })
  await addRecords(db, account, device, 1, [record(8)], true)
  expect(await records(db, code, ana, 0)).toMatchObject({ records: [{ id: 7 }], more: true, asked: [] })

  const next = await replacePrinted(env, account)
  await expect(state(db, code, ana)).rejects.toMatchObject({ status: 404 })
  await state(db, next.code, ana)
  await forget(db, account)
  await expect(state(db, next.code, ana)).rejects.toMatchObject({ status: 404 })
})
