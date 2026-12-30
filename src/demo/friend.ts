import type { Release } from '../api/discogs/types'
import type { Gifts, ProfileHead } from '../lib/cloudApi'
import { itemFromRelease } from '../lib/items'
import catalog from './catalog.json'
import { DEMO_HOUSEMATE, housemateRows } from './household'

// The profile of someone the demo follows, for seeing what a visitor can do on one: a wantlist, with gifts to
// reserve. It's made of releases in the demo's catalog they don't already have, and lasts as long as the page.
const DAY = 24 * 60 * 60 * 1000
const WANTS = 14
const opened = Date.now()

const has = new Set(housemateRows().map((r) => (JSON.parse(r.value!) as { releaseId: number }).releaseId))
const wants = (Object.values(catalog.releases) as unknown as Release[])
  .filter((r) => !has.has(r.id))
  .slice(0, WANTS)
  .map((r, n) => {
    const { title, artist, year, format, thumb, cover } = itemFromRelease(r, 0, 0)
    return { key: String(n).padStart(4, '0'), id: r.id, value: JSON.stringify({ id: r.id, title, artist, year, format, thumb, cover }) }
  })

let taken = wants.filter((_, n) => n === 1 || n === 6).map((w) => w.id)
let mine: Gifts['mine'] = []
const now = (): Gifts => ({ taken, mine, gone: [] })

export const friendProfile = (): ProfileHead => ({
  username: DEMO_HOUSEMATE,
  locked: false,
  badges: [],
  memberSince: opened - 200 * DAY,
  publishedAt: opened,
  sections: ['wantlist'],
  about: null,
  followers: 1,
  following: 0,
  bio: 'Birthday’s in the spring, and I never have enough soul records.',
  pronouns: '',
  setup: {},
  links: {},
  location: '',
  pinned: null,
  gifts: true,
})

export const friendWants = () => wants.map(({ key, value }) => ({ key, value, updatedAt: opened }))
export const friendGifts = async () => now()

export async function reserve(key: string) {
  const { id } = wants.find((w) => w.key === key)!
  mine = [...mine, { release: id, until: Date.now() + 90 * DAY }]
  return now()
}

export async function takeBack(release: number) {
  mine = mine.filter((m) => m.release !== release)
  return now()
}
