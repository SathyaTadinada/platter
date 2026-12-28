// Discogs for the scripts that record data from it. Needs DISCOGS_TOKEN in .env.
const token = process.env.DISCOGS_TOKEN
if (!token) throw new Error('DISCOGS_TOKEN missing')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const USER_AGENT = 'Platter/0.1 +https://platter.tadinada.com'

export async function get(path) {
  for (;;) {
    const res = await fetch(`https://api.discogs.com${path}`, {
      headers: { 'User-Agent': USER_AGENT, Authorization: `Discogs token=${token}` },
    })
    await sleep(1100) // 60 requests a minute
    if (res.status === 429) {
      await sleep(60_000)
      continue
    }
    if (!res.ok) throw new Error(`${res.status} ${path}`)
    return res.json()
  }
}

// The first vinyl pressing of an album with a cover
export async function findVinyl(artist, title) {
  const q = new URLSearchParams({ artist, release_title: title, type: 'release', format: 'Vinyl', per_page: '5' })
  const { results } = await get(`/database/search?${q}`)
  return results.find((r) => r.cover_image && !r.cover_image.endsWith('spacer.gif'))
}
