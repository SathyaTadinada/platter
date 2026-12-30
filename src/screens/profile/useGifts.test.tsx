import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { eventually } from '../../../tests/helpers'
import { Profile } from '../Profile'

const reader = vi.hoisted(() => ({ profile: vi.fn(), profileRows: vi.fn(), gifts: vi.fn(), reserveGift: vi.fn() }))
const session = vi.hoisted(() => ({ now: null as null | { kind: string; username: string } }))
vi.mock('../../hooks/cloud', () => ({ useCloud: () => ({ reader, api: null, username: null }) }))
vi.mock('../../hooks/session', () => ({ useSession: () => ({ session: session.now }), useSignedIn: () => session.now }))
vi.mock('../../hooks/discogsProfile', () => ({ useProfile: () => null }))

let root: Root
let host: HTMLElement
async function open() {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<Profile username="ana" />))
  await eventually(() => expect(host.textContent).toContain('Blue Train'))
}
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  session.now = null
  reader.profile.mockResolvedValue({
    username: 'ana',
    locked: false,
    badges: [],
    memberSince: 0,
    publishedAt: 1,
    sections: ['wantlist'],
    about: null,
    followers: 0,
    following: 0,
    bio: '',
    pronouns: '',
    setup: {},
    links: {},
    location: '',
    pinned: null,
    gifts: true,
  })
  reader.profileRows.mockResolvedValue({
    rows: [
      { key: '1', value: JSON.stringify({ id: 1, title: 'Blue Train', artist: 'John Coltrane' }), updatedAt: 1 },
      { key: '2', value: JSON.stringify({ id: 2, title: 'Maiden Voyage', artist: 'Herbie Hancock' }), updatedAt: 1 },
    ],
    more: false,
  })
  reader.gifts.mockResolvedValue({ taken: [2], mine: [], gone: [] })
})
afterEach(async () => {
  await act(() => root.unmount())
  document.body.innerHTML = ''
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('shows what’s taken only once a visitor starts reserving', async () => {
  await open()
  expect(reader.gifts).not.toHaveBeenCalled()
  expect(host.textContent).not.toContain('Taken')

  await act(async () => button('Reserve a gift')!.click())
  expect(host.textContent).toContain('Taken')
  reader.reserveGift.mockResolvedValue({ taken: [2], mine: [{ release: 1, until: Date.now() }], gone: [] })
  await act(async () => button('I’m getting this')!.click())
  expect(reader.reserveGift).toHaveBeenCalledWith('ana', '1')
  expect(host.textContent).toContain('Yours until')
})

it('has nothing about gifts for the owner', async () => {
  session.now = { kind: 'token', username: 'Ana' }
  await open()
  expect(button('Reserve a gift')).toBeUndefined()
})
