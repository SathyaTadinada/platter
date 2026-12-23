import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '../components/Toaster'
import type { LibraryItem } from '../db/db'
import { useExportCollection } from './exportCollection'
import { invalidateCollectionMeta } from './useCollectionMeta'

const api = vi.hoisted(() => ({ getFolders: vi.fn(), getFields: vi.fn(), download: vi.fn() }))
const signedIn = { client: {}, username: 'me' }
vi.mock('../api/discogs/endpoints', () => ({ getFolders: api.getFolders, getFields: api.getFields }))
vi.mock('./session', () => ({ useSignedIn: () => signedIn }))
vi.mock('../lib/download', () => ({ download: api.download, today: () => '2026-12-22' }))

const record = {
  instanceId: 9,
  releaseId: 7,
  folderId: 2,
  title: 'T',
  artist: 'A',
  format: 'LP',
  rating: 0,
  fields: { 4: 'Mint (M)' },
  dateAdded: '2026-01-01T00:00:00-07:00',
} as unknown as LibraryItem
const folders = { folders: [{ id: 2, name: 'Shelf', count: 1 }] }
const fields = { fields: [{ id: 4, name: 'Media Condition', type: 'dropdown', position: 1, public: false }] }

let root: Root
let host: HTMLElement
let run: ReturnType<typeof useExportCollection>
function Page() {
  run = useExportCollection()
  return <Toaster />
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.resetAllMocks()
  invalidateCollectionMeta()
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<Page />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('waits for the crates and fields, and saves one file however often it’s tapped', async () => {
  let answer = (_: unknown) => {}
  api.getFolders.mockReturnValueOnce(new Promise((r) => (answer = r)))
  api.getFields.mockResolvedValueOnce(fields)
  await act(async () => {
    const first = run([record])
    void run([record])
    await Promise.resolve()
    expect(api.download).not.toHaveBeenCalled()
    answer(folders)
    await first
  })
  expect(api.download).toHaveBeenCalledTimes(1)
  const csv = api.download.mock.calls[0][1] as string
  expect(csv).toContain('Collection Media Condition')
  expect(csv).toContain('Mint (M)')
  expect(csv).toContain('Shelf')
})

it('saves nothing when they can’t be loaded, and can be tried again', async () => {
  api.getFolders.mockResolvedValue(folders)
  api.getFields.mockRejectedValueOnce(new Error('You’re offline.')).mockResolvedValueOnce(fields)
  await act(() => run([record]))
  expect(api.download).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Couldn’t export your collection. You’re offline.')
  await act(() => run([record]))
  expect(api.download).toHaveBeenCalledTimes(1)
})
