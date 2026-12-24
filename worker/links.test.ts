import { expect, it } from 'vitest'
import { handleFrom, validHandle, type LinkService } from './links'

it.each<[LinkService, string, string]>([
  ['instagram', '@crate.digger', 'crate.digger'],
  ['instagram', 'https://www.instagram.com/crate.digger/reels/', 'crate.digger'],
  ['youtube', 'https://www.youtube.com/@digger/videos', 'digger'],
  ['youtube', 'https://youtube.com/c/digger/about', 'digger'],
  ['tiktok', 'https://www.tiktok.com/@digger/video/123', 'digger'],
  ['bandcamp', 'https://digger.bandcamp.com/music', 'digger.bandcamp.com'],
  ['bandcamp', 'https://bandcamp.com/digger/wishlist', 'digger'],
  ['reddit', 'https://www.reddit.com/user/digger/comments/', 'digger'],
  ['mastodon', 'https://mastodon.social/@digger/123', 'digger@mastodon.social'],
  ['bluesky', 'https://bsky.app/profile/digger.bsky.social', 'digger.bsky.social'],
  ['spotify', 'https://open.spotify.com/user/digger?si=1', 'digger'],
])('takes the name from %s: %s', (service, link, name) => {
  expect(handleFrom(service, link)).toBe(name)
  expect(validHandle(service, name)).toBe(true)
})

it.each<[LinkService, string]>([
  ['facebook', 'https://www.facebook.com/profile.php?id=1000'],
  ['youtube', 'https://www.youtube.com/channel/UCabcdef'],
])('turns away a link with no name in it, like %s: %s', (service, link) => {
  expect(validHandle(service, handleFrom(service, link))).toBe(false)
})
