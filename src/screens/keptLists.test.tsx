import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { forgetKept } from '../db/kept'
import { trackLocation } from '../lib/nav'
import { Connections } from './account/Connections'
import { Following } from './Following'
import { People } from './search/People'

const about = JSON.stringify({})
const row = (n: number) => ({
  username: 'ana',
  key: `2026-12-0${n}T00:00:00-07:00:${n}`,
  value: JSON.stringify({ id: n, title: `Record ${n}`, artist: 'Someone' }),
})
const cloud = vi.hoisted(() => ({
  api: { follows: vi.fn(), feed: vi.fn() },
  reader: { searchProfiles: vi.fn() },
  username: 'me',
  enabled: true,
}))
vi.mock('../hooks/cloud', () => ({ useCloud: () => cloud }))
vi.mock('./search/NewFromFollowing', () => ({ NewFromFollowing: () => null }))

let root: Root
let host: HTMLElement
async function show(page: ReactNode) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(page))
}
const leave = () => act(() => root.unmount())
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  cloud.api.follows.mockResolvedValue({ following: [] })
})
afterEach(async () => {
  await leave()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('finds a people search as it was left', async () => {
  history.pushState(null, '', '/search?who=1')
  trackLocation('/search', 'who=1')
  cloud.reader.searchProfiles.mockResolvedValue({ found: [{ username: 'ana', about, publishedAt: 0, following: 'none' }] })
  vi.useFakeTimers()
  await show(<People />)
  const input = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'an')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  expect(host.textContent).toContain('ana')
  await leave()

  await show(<People />)
  expect(host.querySelector('input')!.value).toBe('an')
  expect(host.textContent).toContain('ana') // straight away, before it's searched again
})

it('keeps every page of what the people you follow added', async () => {
  history.pushState(null, '', '/following')
  trackLocation('/following', '')
  cloud.api.feed.mockResolvedValueOnce({ items: [row(2)], more: true }).mockResolvedValueOnce({ items: [row(1)], more: false })
  await show(<Following />)
  await act(async () => button('Show more')!.click())
  expect(host.textContent).toContain('Record 1')
  await leave()

  await show(<Following />)
  expect(host.textContent).toContain('Record 2')
  expect(host.textContent).toContain('Record 1')
  expect(cloud.api.feed).toHaveBeenCalledTimes(2)
})

it('shows people as they were while they load again, and nothing kept from an account that was left', async () => {
  const everyone = { followers: [{ username: 'ana' }], following: [], requests: [], blocked: [] }
  cloud.api.follows.mockResolvedValueOnce(everyone).mockReturnValue(new Promise(() => {}))
  await show(<Connections />)
  expect(host.textContent).toContain('ana')
  await leave()

  await show(<Connections />)
  expect(host.textContent).toContain('ana')
  await leave()

  forgetKept()
  await show(<Connections />)
  expect(host.textContent).not.toContain('ana')
})
