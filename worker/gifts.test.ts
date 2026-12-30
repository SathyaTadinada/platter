import { expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import { discogsSignIn, forget } from './account'
import { deviceAccount } from './devices'
import { clearReserved, gifts, reserve, reserved, takeBack } from './gifts'
import { head, publish, rows, setGifts, setSections, settings, setWho, unpublish } from './profile'
import { count, type DB } from './shared'
import { clearExpired } from './visitor'

const DAY = 24 * 60 * 60_000
const ana = 'a'.repeat(43)
const ben = 'b'.repeat(43)
const keyOf = (release: number) => `2230000000000:${String(release).padStart(10, '0')}`
const want = (release: number) => ({ kind: 'want' as const, key: keyOf(release), value: `{"id":${release}}`, updatedAt: 1000 })

async function wantlist(releases = [1, 2, 3]) {
  const db: DB = testDB()
  const { device } = await discogsSignIn(db, { id: 42, username: 'sam' }, true, 1000)
  const id = await deviceAccount(db, device, 1000)
  await setWho(db, id, 'public')
  await setSections(db, id, { wantlist: 'public' })
  await publish(db, id, releases.map(want))
  await setGifts(db, id, true)
  return { db, id }
}

it('shows other visitors what is taken, and only lets the one who took it take it back', async () => {
  const { db } = await wantlist()
  expect((await reserve(db, 'sam', keyOf(2), ana)).mine).toMatchObject([{ release: 2 }])
  expect(await gifts(db, 'sam', ben)).toEqual({ taken: [2], mine: [], gone: [] })
  await expect(reserve(db, 'sam', keyOf(2), ben)).rejects.toMatchObject({ status: 409 })
  await expect(reserve(db, 'sam', keyOf(9), ben)).rejects.toMatchObject({ status: 404 })
  expect((await takeBack(db, 'sam', 2, ben)).taken).toEqual([2])
  await takeBack(db, 'sam', 2, ana)
  expect((await gifts(db, 'sam', ben)).taken).toEqual([])
})

it('says nothing to the owner until they ask', async () => {
  const { db, id } = await wantlist()
  const seen = async () =>
    JSON.stringify([await head(db, 'sam', id), await rows(db, 'sam', 'wantlist', undefined, id), await settings(db, id)])
  const before = await seen()
  await reserve(db, 'sam', keyOf(2), ana)
  expect(await seen()).toBe(before)
  await expect(gifts(db, 'sam', ben, id)).rejects.toMatchObject({ status: 404 })
  expect(await reserved(db, id)).toEqual({ releases: [2] })
  await reserve(db, 'sam', keyOf(1), ana)
  // one that whoever made it can't undo anymore, open to someone else again
  await clearReserved(db, id, 2)
  expect(await reserved(db, id)).toEqual({ releases: [1] })
  await reserve(db, 'sam', keyOf(2), ben)
  await clearReserved(db, id)
  expect(await reserved(db, id)).toEqual({ releases: [] })
})

it('is closed while it is off, Private, or without a wantlist, and keeps what was reserved', async () => {
  const { db, id } = await wantlist()
  await reserve(db, 'sam', keyOf(2), ana)
  const closed = () => expect(gifts(db, 'sam', ana)).rejects.toMatchObject({ status: 404 })

  await setGifts(db, id, false)
  await closed()
  expect((await head(db, 'sam'))?.gifts).toBe(false)
  await setGifts(db, id, true)
  await setWho(db, id, 'private')
  await closed()
  await setWho(db, id, 'followers')
  await closed()
  await setWho(db, id, 'public')
  await setSections(db, id, { wantlist: 'off' })
  await closed()
  await setSections(db, id, { wantlist: 'public' })
  await publish(db, id, [want(2)])
  expect((await gifts(db, 'sam', ana)).mine).toMatchObject([{ release: 2 }])
})

it('tells whoever reserved a record when it leaves the wantlist, and has it back if the record is', async () => {
  const { db, id } = await wantlist()
  await reserve(db, 'sam', keyOf(2), ana)
  await unpublish(db, id, 'wantlist', [keyOf(2)])
  expect((await gifts(db, 'sam', ana)).gone).toEqual([2])
  await publish(db, id, [want(2)])
  expect((await gifts(db, 'sam', ana)).gone).toEqual([])
})

it('ends by itself, and one visitor can only take so many', async () => {
  const many = Array.from({ length: 21 }, (_, i) => i + 1)
  const { db, id } = await wantlist(many)
  for (const r of many.slice(0, 20)) await reserve(db, 'sam', keyOf(r), ana, null, 1000)
  await expect(reserve(db, 'sam', keyOf(21), ana, null, 1000)).rejects.toMatchObject({ status: 422 })
  // up for anyone again, cleared or not
  const later = 1000 + 90 * DAY
  expect((await reserve(db, 'sam', keyOf(1), ben, null, later)).mine).toMatchObject([{ release: 1 }])
  await clearExpired(db, later)
  expect(await count(db, 'SELECT COUNT(*) AS n FROM gifts')).toBe(1)
  await forget(db, id)
  expect(await count(db, 'SELECT COUNT(*) AS n FROM gifts')).toBe(0)
})
