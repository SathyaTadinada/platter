import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { db, type QueueItem } from '../db/db'
import { QueueProvider } from './queue'

const session = { client: {}, session: { username: 'me' } }
const sync = { sync: vi.fn() }
vi.mock('./session', () => ({ useSession: () => session }))
vi.mock('./sync', () => ({ useSync: () => sync }))
// a new function on every render, as the real one is
vi.mock('./cloud', () => ({ useCloud: () => ({ claim: async () => true }) }))

it('leaves a record being added alone when the page around it re-renders', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const settle = () => act(() => new Promise((r) => setTimeout(r, 50)))
  // opening puts back what an earlier visit left half added, so once that's done it has settled
  const left = await db.queue.add({ status: 'adding', createdAt: 0, source: 'scan' } as QueueItem)
  await act(async () => root.render(<QueueProvider>one</QueueProvider>))
  await eventually(async () => expect((await db.queue.get(left))?.status).toBe('ready'))
  const id = await db.queue.add({ status: 'adding', createdAt: 1, source: 'scan' } as QueueItem)
  await act(async () => root.render(<QueueProvider>two</QueueProvider>))
  await settle()
  expect((await db.queue.get(id))?.status).toBe('adding')
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
