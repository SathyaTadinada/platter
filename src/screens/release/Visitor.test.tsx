import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteRecords } from '../../lib/seenRecords'
import { VisitorRelease } from './Visitor'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const row = {
  id: 7,
  title: 'Rumours',
  artist: 'Fleetwood Mac',
  year: 1977,
  label: 'Warner Bros. Records',
  format: 'Vinyl, LP, Album',
  cover: 'https://i.discogs.com/c.jpg',
  copy: { rating: 4, fields: [['Media Condition', 'Near Mint (NM or M-)']] },
}
const profileItem = vi.fn(async () => ({ key: '1:2', value: JSON.stringify(row) }))
vi.mock('../../hooks/cloud', () => ({ useCloud: () => ({ reader: { profileItem } }) }))
vi.mock('../../hooks/session', () => ({ useSession: () => ({ session: null }) }))

const host = document.createElement('div')
document.body.append(host)
const root = createRoot(host)
afterEach(() => act(() => root.render(null)))
const text = () => host.textContent ?? ''
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))
const at = (url: string) => history.replaceState(null, '', url)

describe('VisitorRelease', () => {
  it('shows the record and their copy as the profile published them, without Discogs', async () => {
    at('/release/7?from=sam&copy=1%3A2')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await act(() => root.render(<VisitorRelease id="7" />))
    await settle()
    expect(profileItem).toHaveBeenCalledWith('sam', '1:2')
    expect(text()).toContain('Rumours')
    expect(text()).toContain('Warner Bros. Records')
    expect(text()).toContain('1977')
    expect(text()).toContain('sam’s copy')
    expect(text()).toContain('Near Mint (NM or M-)')
    expect(text()).not.toContain('Tracklist')
    expect(host.querySelector('a[href="https://www.discogs.com/release/7"]')).not.toBeNull()
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('api.discogs.com'))).toBe(false)
  })

  it('uses a record seen on a profile when the link has no copy', async () => {
    at('/release/20')
    noteRecords({ pinned: { id: 20, title: 'Aja', artist: 'Steely Dan', thumb: 'https://i.discogs.com/t.jpg' } })
    await act(() => root.render(<VisitorRelease id="20" />))
    await settle()
    expect(text()).toContain('Aja')
    expect(text()).toContain('Steely Dan')
  })

  it('links to Discogs when it knows nothing about the record', async () => {
    at('/release/30')
    await act(() => root.render(<VisitorRelease id="30" />))
    await settle()
    expect(text()).toContain('View on Discogs')
  })
})
