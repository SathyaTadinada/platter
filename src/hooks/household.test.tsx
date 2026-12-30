import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { CloudApi } from '../lib/cloudApi'
import { NOBODY } from '../lib/household'
import { eventually } from '../../tests/helpers'
import { HouseholdProvider, useHousehold } from './household'

let state = NOBODY
const api = { household: vi.fn(async () => state) } as unknown as CloudApi
vi.mock('./session', () => ({ useSession: () => ({ session: null, client: null }) }))
vi.mock('./cloud', () => ({ useCloud: () => ({ api, available: true, enabled: true }) }))
vi.mock('./useCollectionMeta', () => ({ useCollectionMeta: () => ({ data: null }) }))
vi.mock('./useFields', () => ({ useFieldMatches: () => null }))

afterEach(() => vi.useRealTimers())

it('finds an invitation while the app is open, without a household yet', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const page = document.createElement('div')
  const root = createRoot(page)
  const Invites = () => <>{useHousehold().state?.invites.map((i) => i.username)}</>
  await act(async () =>
    root.render(
      <HouseholdProvider>
        <Invites />
      </HouseholdProvider>,
    ),
  )
  state = { ...NOBODY, invites: [{ id: 'h1', username: 'ana', since: 1 }] } as typeof NOBODY
  await act(() => vi.advanceTimersByTimeAsync(5 * 60_000))
  await eventually(() => expect(page.textContent).toBe('ana'))
  act(() => root.unmount())
})
