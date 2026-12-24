import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import { db, type LibraryItem } from '../db/db'
import { Record } from './Record'

const api = vi.hoisted(() => ({ setFieldValue: vi.fn(), editInstance: vi.fn() }))
const notes = { id: 3, name: 'Notes', type: 'textarea', lines: 3, position: 3, public: false }
const text = (id: number, name: string) => ({ id, name, type: 'textarea', lines: 1, position: id, public: false })
const signedIn = { client: {}, username: 'me' }
const meta = { data: { folders: [{ id: 1, name: 'Uncategorized', count: 1 }], fields: [notes, text(4, 'Shop'), text(5, 'Shelf')] } }
vi.mock('../api/discogs/endpoints', async (original) => ({ ...(await original<object>()), ...api, getRelease: async () => undefined }))
vi.mock('../hooks/session', () => ({ useSignedIn: () => signedIn }))
vi.mock('../hooks/useCollectionMeta', () => ({ useCollectionMeta: () => meta, invalidateCollectionMeta: () => {} }))
vi.mock('../hooks/useFields', () => ({ useFieldMatches: () => null, useFieldSuggestions: () => [[], [], []] }))
vi.mock('../components/Profile', () => ({ useProfile: () => undefined }))
vi.mock('../components/MarketPrice', () => ({ MarketPrice: () => null }))
// says what the page has for the record, which comes back from the database a moment after an edit
vi.mock('../components/PlayButton', () => ({
  PlayButton: ({ item }: { item: LibraryItem }) => <i data-fields={Object.values(item.fields).join()} />,
}))
vi.mock('../lib/barcodes', () => ({ rememberRelease: () => {} }))
vi.mock('../lib/stylus', () => ({ rememberLength: () => {} }))

let root: Root
let host: HTMLElement
async function type(label: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  const sent = api.setFieldValue.mock.calls.length
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => void input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await eventually(() => expect(api.setFieldValue).toHaveBeenCalledTimes(sent + 1))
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
  await eventually(() => expect(host.querySelector('input[aria-label="Shop"]')).not.toBeNull())
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('ticks a detail only once Discogs has it', async () => {
  api.setFieldValue.mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  await eventually(() => expect(ticks()).toBe(1))
  api.setFieldValue.mockRejectedValueOnce(new Error('No luck'))
  await type('Shelf', 'Top')
  await eventually(() => expect(host.textContent).toContain('No luck'))
  expect(ticks()).toBe(1)
  expect((await db.collection.get(9))?.fields).toEqual({ 4: 'Amoeba' })
})

it('keeps another edit made while one that fails was saving', async () => {
  let fail = (_: Error) => {}
  api.setFieldValue.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  await type('Shelf', 'Top')
  await act(async () => fail(new Error('No luck')))
  await eventually(() => expect(host.textContent).toContain('No luck'))
  expect((await db.collection.get(9))?.fields).toEqual({ 5: 'Top' })
})

it('keeps a newer edit to the same detail when the older one fails', async () => {
  let fail = (_: Error) => {}
  api.setFieldValue.mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce(null)
  await type('Shop', 'Amoeba')
  await eventually(() => expect(host.querySelector('[data-fields="Amoeba"]')).not.toBeNull())
  await type('Shop', 'Rough Trade')
  await act(async () => fail(new Error('No luck')))
  await eventually(() => expect(host.textContent).toContain('No luck'))
  expect((await db.collection.get(9))?.fields).toEqual({ 4: 'Rough Trade' })
})

it('puts a detail back on Escape instead of saving it', async () => {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Shop"]')!
  const sent = api.setFieldValue.mock.calls.length
  await act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Amoeba')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(input.value).toBe('Amoeba')
  await act(async () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  await eventually(() => expect(input.value).toBe(''))
  expect(document.activeElement).not.toBe(input)
  expect((await db.collection.get(9))?.fields).toEqual({})
  // leaving it again after typing something new still saves
  api.setFieldValue.mockResolvedValueOnce(null)
  await type('Shop', 'Rough Trade')
  expect(api.setFieldValue).toHaveBeenCalledTimes(sent + 1)
})

it('leaves notes that didn’t save in the field, to try again', async () => {
  const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Notes"]')!
  let fail = (_: Error) => {}
  api.setFieldValue.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'A long note')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => void field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await eventually(() => expect(host.querySelector('[data-fields="A long note"]')).not.toBeNull())
  await act(async () => fail(new Error('No luck')))
  await eventually(() => expect(host.querySelector('[data-fields=""]')).not.toBeNull())
  expect(field.value).toBe('A long note')
  api.setFieldValue.mockResolvedValueOnce(null)
  await act(async () => void field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await eventually(async () => expect((await db.collection.get(9))?.fields).toEqual({ 3: 'A long note' }))
})
