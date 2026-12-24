import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { db, type LibraryItem } from '../db/db'
import { trackLocation } from '../lib/nav'
import type { Play } from '../lib/plays'
import { NowPlaying } from './NowPlaying'

const logPlay = vi.hoisted(() => vi.fn())
const signedIn = { client: {}, username: 'me' }
vi.mock('../hooks/session', () => ({ useSignedIn: () => signedIn }))
vi.mock('../hooks/plays', () => ({ useLogPlay: () => ({ log: logPlay }) }))
vi.mock('../hooks/useCollectionMeta', () => ({ useCollectionMeta: () => ({}), invalidateCollectionMeta: () => {} }))
vi.mock('../components/PlayButton', () => ({ PlaySummary: () => null }))
vi.mock('../lib/barcodes', () => ({ releasesWithBarcode: async () => [7], rememberBarcode: () => {}, rememberRelease: () => {} }))

let root: Root
let host: HTMLElement
const text = () => host.textContent ?? ''
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)

// a scan (from the Scan page) opens the page as a new place in history, which stays the same on Back and on a reload
function scan() {
  history.pushState(null, '', '/scan')
  trackLocation('/scan', '')
  history.pushState(null, '', '/play?barcode=123')
  trackLocation('/play', 'barcode=123')
}
async function open() {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<NowPlaying />))
}
const leave = async () => {
  await act(async () => root.unmount())
  host.remove()
}
const logs = async (item: LibraryItem) => {
  const play = { instanceId: item.instanceId, releaseId: item.releaseId, at: Date.now(), before: {} } as Play
  return { ...play, id: await db.plays.add(play) }
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  logPlay.mockReset().mockImplementation(logs)
  await db.plays.clear()
  await db.collection.put({ instanceId: 9, releaseId: 7, folderId: 1, title: 'Rumours', artist: 'F', fields: {} } as unknown as LibraryItem)
})
afterEach(async () => {
  await leave()
  vi.unstubAllGlobals()
})

it('logs a scan once, however often its page is opened again', async () => {
  scan()
  await open()
  await eventually(() => expect(text()).toContain('Logged'))
  await leave()
  await open()
  await eventually(() => expect(text()).toContain('Logged'))
  expect(logPlay).toHaveBeenCalledTimes(1)

  // scanned again, it's another play
  await leave()
  scan()
  await open()
  await eventually(() => expect(logPlay).toHaveBeenCalledTimes(2))
})

it('waits for a play still being logged rather than logging it again', async () => {
  let finish = () => {}
  logPlay.mockImplementationOnce(async (item: LibraryItem) => {
    await new Promise<void>((done) => (finish = done))
    return logs(item)
  })
  scan()
  await open()
  await eventually(() => expect(text()).toContain('Logging'))
  await leave()
  await open()
  await eventually(() => expect(text()).toContain('Logging'))
  await act(async () => finish())
  await eventually(() => expect(text()).toContain('Logged'))
  expect(logPlay).toHaveBeenCalledTimes(1)
})

it('still knows after a reload', async () => {
  scan()
  await open()
  await eventually(() => expect(text()).toContain('Logged'))
  await leave()
  const place = history.state
  vi.resetModules()
  history.replaceState(place, '')
  const fresh = await import('./NowPlaying')
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<fresh.NowPlaying />))
  await eventually(() => expect(text()).toContain('Logged'))
  expect(logPlay).toHaveBeenCalledTimes(1)
})

it('says so when the play didn’t go through, and tries again', async () => {
  logPlay.mockResolvedValueOnce(null)
  scan()
  await open()
  await eventually(() => expect(text()).toContain('Not logged'))
  await act(async () => button('Try again')!.click())
  await eventually(() => expect(text()).toContain('Logged'))
  expect(text()).not.toContain('Not logged')
})
