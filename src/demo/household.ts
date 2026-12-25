import { itemFromRelease } from '../lib/library'
import type { HouseholdRow } from '../lib/cloud'
import type { Release } from '../api/discogs/types'
import catalog from './catalog.json'
import collection from '../../tests/fixtures/collection-demo.json'

// The demo's housemate has the releases in the demo's catalog that aren't in the sample collection
export const DEMO_HOUSEMATE = 'sam'
const DAY = 24 * 60 * 60 * 1000
const GRADES = ['Near Mint (NM or M-)', 'Very Good Plus (VG+)', 'Very Good (VG)']

export function housemateRows(now = Date.now()): HouseholdRow[] {
  const mine = new Set((collection as { releases: { basic_information: { id: number } }[] }).releases.map((r) => r.basic_information.id))
  const theirs = (Object.values(catalog.releases) as unknown as Release[]).filter((r) => !mine.has(r.id))
  return theirs.map((r, n) => {
    const { instanceId, folderId: _folder, rating: _rating, fields: _fields, ...item } = itemFromRelease(r, 9_000_000_001 + n, 0)
    const added = new Date(now - (20 + n * 23) * DAY).toISOString()
    const copy = { ...(n % 3 ? { rating: 3 + (n % 3) } : {}), fields: [['Media Condition', GRADES[n % 3], 'mediaCondition']] }
    return { key: String(instanceId), value: JSON.stringify({ ...item, dateAdded: added, copy }) }
  })
}
