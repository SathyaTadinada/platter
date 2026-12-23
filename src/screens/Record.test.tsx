import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db, type LibraryItem } from '../db/db'
import { Record } from './Record'

const api = vi.hoisted(() => ({ setFieldValue: vi.fn(), editInstance: vi.fn() }))
const text = (id: number, name: string) => ({ id, name, type: 'textarea', lines: 1, position: id, public: false })
const signedIn = { client: {}, username: 'me' }
const meta = { data: { folders: [{ id: 1, name: 'Uncategorized', count: 1 }], fields: [text(4, 'Shop'), text(5, 'Shelf')] } }
vi.mock('../api/discogs/endpoints', async (original) => ({ ...(await original<object>()), ...api, getRelease: async () => undefined }))
vi.mock('../hooks/session', () => ({ useSignedIn: () => signedIn }))
vi.mock('../hooks/useCollectionMeta', () => ({ useCollectionMeta: () => meta, invalidateCollectionMeta: () => {} }))
vi.mock('../hooks/useFields', () => ({ useFieldMatches: () => null, useFieldSuggestions: () => [[], [], []] }))
vi.mock('../components/Profile', () => ({ useProfile: () => undefined }))
vi.mock('../components/MarketPrice', () => ({ MarketPrice: () => null }))
vi.mock('../components/PlayButton', () => ({ PlayButton: () => null }))
vi.mock('../lib/barcodes', () => ({ rememberRelease: () => {} }))
vi.mock('../lib/stylus', () => ({ rememberLength: () => {} }))

let root: Root
let host: HTMLElement
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)))
async function type(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => void input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await settle()
}
const ticks = () => host.querySelectorAll('[aria-label="Saved"]').length

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await db.collection.put({
    instanceId: 9,
    releaseId: 7,
    folderId: 1,
    title: 'T',
    artist: 'A',
    rating: 0,
    fields: {},
    genres: [],
    styles: [],
    dateAdded: '2026-01-01T00:00:00-07:00',
  } as unknown as LibraryItem)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Record id="9" />))
  await settle()
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('ticks a detail only once Discogs has it', async () => {
  api.setFieldValue.mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  expect(ticks()).toBe(1)
  api.setFieldValue.mockRejectedValueOnce(new Error('No luck'))
  await type('Shelf', 'Top')
  expect(ticks()).toBe(1)
  expect(host.textContent).toContain('No luck')
  expect((await db.collection.get(9))?.fields).toEqual({ 4: 'Amoeba' })
})

it('keeps another edit made while one that fails was saving', async () => {
  let fail = (_: Error) => {}
  api.setFieldValue.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  await type('Shelf', 'Top')
  await act(async () => fail(new Error('No luck')))
  await settle()
  expect((await db.collection.get(9))?.fields).toEqual({ 5: 'Top' })
})

it('keeps a newer edit to the same detail when the older one fails', async () => {
  let fail = (_: Error) => {}
  api.setFieldValue.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  await type('Shop', 'Rough Trade')
  await act(async () => fail(new Error('No luck')))
  await settle()
  expect((await db.collection.get(9))?.fields).toEqual({ 4: 'Rough Trade' })
})
