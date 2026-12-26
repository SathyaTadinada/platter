import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { eventually } from '../../tests/helpers'
import type { SearchResult } from '../api/discogs/types'
import { db } from '../db/db'
import type { Ranked } from '../lib/runout'
import { Results } from './Results'

const pressings = ['US', 'US', 'UK', 'US'].map((country, i) => ({
  id: i + 1,
  title: `A - T${i + 1}`,
  country,
  format: ['Vinyl'],
  uri: '/release/1',
}))
let paged: object[] = []
const signedIn = { client: {}, session: { kind: 'token' } }
vi.mock('../hooks/session', () => ({ useSignedIn: () => signedIn, useSession: () => ({}) }))
const page = vi.hoisted(() => ({ kept: undefined as unknown }))
vi.mock('../lib/nav', async (original) => ({
  ...(await original<object>()),
  savedPage: () => page.kept,
  rememberPage: (v: unknown) => void (page.kept = v),
}))
vi.mock('../hooks/signOut', () => ({ useSignOut: () => () => {} }))
vi.mock('../api/discogs/endpoints', async (original) => ({
  ...(await original<object>()),
  searchReleases: async (_: unknown, __: unknown, n = 1) => paged[n - 1] ?? { results: pressings },
}))
vi.mock('../components/ReleaseCardView', () => ({
  DiscogsCredit: () => null,
  ReleaseCardView: ({ card, own }: { card: { id: number }; own?: object }) => <li data-card={card.id} data-own={Boolean(own)} />,
}))
// it ranks after drawing, so the order it gave still has every pressing right after a filter takes some out
vi.mock('../components/RunoutPanel', () => ({
  RunoutButton: () => null,
  RunoutMatch: () => null,
  RunoutPanel: ({ candidates, onRanked }: { candidates: SearchResult[]; onRanked: (r: Ranked<SearchResult>[]) => void }) => {
    useEffect(() => onRanked([...candidates].reverse().map((item) => ({ item, result: {} }) as Ranked<SearchResult>)), [candidates])
    return null
  },
}))
vi.mock('../components/ResultFilterSheet', () => ({
  ResultFilterSheet: ({ onChange }: { onChange: (f: object) => void }) => (
    <>
      <button onClick={() => onChange({ country: 'US' })}>US only</button>
      <button onClick={() => onChange({})}>Any country</button>
    </>
  ),
}))

it('filters results that are in runout order', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  history.replaceState(null, '', '/results?title=T')
  const host = document.createElement('div')
  const root = createRoot(host)
  const cards = () => [...host.querySelectorAll<HTMLElement>('[data-card]')].map((c) => c.dataset.card)
  const press = (name: string) => act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click())
  await act(async () => root.render(<Results />))
  await eventually(() => expect(cards()).toEqual(['4', '3', '2', '1']))
  await press('Filters')
  await press('US only')
  expect(cards()).toEqual(['4', '2', '1'])
  await act(async () => root.unmount())

  // coming back brings the filter with it, and clearing it says what you own among the rest
  const again = createRoot(host)
  await act(async () => again.render(<Results />))
  await eventually(() => expect(cards()).toEqual(['4', '2', '1']))
  await press('Filters · 1')
  await press('Any country')
  expect(cards()).toEqual(['4', '3', '2', '1'])
  await eventually(() => expect(host.querySelectorAll('[data-own="true"]')).toHaveLength(4))
  await act(async () => again.unmount())
  vi.unstubAllGlobals()
})

it('shows every match you own from the start, and loads pages until there’s more of what’s picked', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  page.kept = undefined
  const at = (...ids: number[]) => ({
    results: ids.map((id) => ({ ...pressings[0], id, master_id: id === 9 ? 50 : 0 })),
    pagination: { pages: 4 },
  })
  paged = [at(1, 2, 3, 4), at(5, 6), at(9), at(10)]
  await db.collection.put({
    instanceId: 1,
    releaseId: 70,
    masterId: 50,
    artist: 'T',
    title: 'Mine',
    formatNames: [],
    formatTags: [],
  } as never)
  history.replaceState(null, '', '/results?q=T')
  const host = document.createElement('div')
  const root = createRoot(host)
  const cards = () => [...host.querySelectorAll<HTMLElement>('[data-card]')].map((c) => c.dataset.card).sort()
  const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent!.startsWith(name))
  const press = (name: string) => act(async () => button(name)!.click())
  await act(async () => root.render(<Results />))
  await eventually(() => expect(button('You own')).toBeDefined())
  await press('You own')
  expect(cards()).toEqual(['70'])
  expect(button('Show more')).toBeUndefined()
  await press('Not owned')
  await press('Show more')
  await eventually(() => expect(cards()).toEqual(['1', '2', '3', '4', '5', '6']))
  await press('Show more')
  await eventually(() => expect(cards()).toEqual(['1', '10', '2', '3', '4', '5', '6'])) // past page 3, which has none
  expect(button('Show more')).toBeUndefined()
  await press('Other pressing')
  expect(cards()).toEqual(['9'])
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})
