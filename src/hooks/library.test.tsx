import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { wipeLocalData } from '../auth/auth'
import { db, setSetting, type LibraryItem } from '../db/db'
import { isCurrent, useLibrary, useRecord } from './library'

const HOUR = 60 * 60 * 1000
let root: Root | undefined
let seen: string[] // what each render had to show

function Shelf() {
  const library = useLibrary()
  seen.push(library ? `${library.items.length} ${isCurrent(library.syncedAt) ? 'current' : 'old'}` : 'nothing')
  return null
}
function One({ id }: { id: number }) {
  const item = useRecord(id)
  seen.push(item === undefined ? 'nothing' : item ? item.title : 'gone')
  return null
}
const leave = () => act(async () => root?.unmount())
async function open(page: React.ReactNode) {
  await leave()
  seen = []
  root = createRoot(document.createElement('div'))
  await act(async () => root!.render(page))
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await db.collection.put({ instanceId: 9, releaseId: 7, title: 'Kind of Blue', fields: {} } as unknown as LibraryItem)
  await setSetting('collectionSyncedAt', Date.now())
  await open(<Shelf />)
  await eventually(() => expect(seen.at(-1)).toBe('1 current'))
})
afterEach(async () => {
  await leave()
  vi.unstubAllGlobals()
  await wipeLocalData()
})

it('never calls the collection old before its sync time is read, and has it at once the next time', async () => {
  expect(new Set(seen)).toEqual(new Set(['nothing', '1 current']))
  await open(<Shelf />)
  expect(seen[0]).toBe('1 current')
})

it('opens a record from the collection at once, and notices one that is gone', async () => {
  await open(<One id={9} />)
  expect(seen[0]).toBe('Kind of Blue')
  await db.collection.delete(9)
  await eventually(() => expect(seen.at(-1)).toBe('gone'))
})

it('waits for the database when what it kept is too old', async () => {
  await leave()
  const now = Date.now()
  await setSetting('collectionSyncedAt', now + 7 * HOUR)
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 7 * HOUR)
  await open(<Shelf />)
  await eventually(() => expect(seen.at(-1)).toBe('1 current'))
  expect(seen).not.toContain('1 old')
  clock.mockRestore()
})

it('keeps nothing after signing out', async () => {
  await leave()
  await wipeLocalData()
  await open(<Shelf />)
  expect(seen[0]).toBe('nothing')
})
