// Where someone can be found elsewhere: a username for each service, never a link of their own. Links
// are built from these, so a profile can only ever point at the services listed here. Shared by the
// Worker (which checks them) and the app (which shows them), so nothing here touches the server.

export const LINK_SERVICES = [
  'instagram',
  'tiktok',
  'x',
  'threads',
  'bluesky',
  'facebook',
  'mastodon',
  'reddit',
  'youtube',
  'twitch',
  'spotify',
  'lastfm',
  'soundcloud',
  'bandcamp',
] as const
export type LinkService = (typeof LINK_SERVICES)[number]
export type Links = Partial<Record<LinkService, string>>

export const LINK_NAMES: Record<LinkService, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X',
  threads: 'Threads',
  bluesky: 'Bluesky',
  facebook: 'Facebook',
  mastodon: 'Mastodon',
  reddit: 'Reddit',
  youtube: 'YouTube',
  twitch: 'Twitch',
  spotify: 'Spotify',
  lastfm: 'Last.fm',
  soundcloud: 'SoundCloud',
  bandcamp: 'Bandcamp',
}

const PLAIN = /^[A-Za-z0-9._-]{1,40}$/
const PATTERNS: Partial<Record<LinkService, RegExp>> = {
  bluesky: /^[A-Za-z0-9.-]{3,60}$/, // a domain, like name.bsky.social
  mastodon: /^[A-Za-z0-9_]{1,30}@[A-Za-z0-9.-]{3,60}$/, // name@server
}

// Where each service puts the name in a profile's address. Nothing when it's some other page.
function nameIn(service: LinkService, url: URL): string | undefined {
  const parts = url.pathname.split('/').filter(Boolean)
  const after = (...words: string[]) => parts[parts.findIndex((p) => words.includes(p)) + 1 || Infinity]
  const at = parts.find((p) => p.startsWith('@'))?.slice(1)
  switch (service) {
    case 'mastodon':
      return at && `${at}@${url.hostname}` // https://server/@name
    case 'tiktok':
    case 'threads':
      return at
    case 'youtube':
      return at ?? after('c', 'user') ?? (parts.length === 1 && !url.search ? parts[0] : undefined)
    case 'bluesky':
      return after('profile')
    case 'reddit':
      return after('user', 'u')
    case 'spotify':
    case 'lastfm':
      return after('user')
    case 'facebook':
      return ['profile.php', 'people'].includes(parts[0]) ? undefined : parts[0]
    case 'bandcamp':
      // an artist's page is at an address of its own, a fan's is under bandcamp.com
      return /^(www\.)?bandcamp\.com$/i.test(url.hostname) ? parts[0] : url.hostname
    default:
      return parts[0]
  }
}

// Takes a username however it was typed: with an @ in front, or a whole profile link pasted in. A link
// without a name in it comes back as it was, which isn't a valid one.
export function handleFrom(service: LinkService, raw: string): string {
  let text = raw.trim()
  if (/^https?:\/\//i.test(text)) {
    try {
      text = nameIn(service, new URL(text)) ?? text
    } catch {
      return text
    }
  }
  return text.replace(/^@/, '')
}

export const validHandle = (service: LinkService, handle: string) => (PATTERNS[service] ?? PLAIN).test(handle)

export function linkFor(service: LinkService, handle: string): string {
  const h = encodeURIComponent(handle)
  switch (service) {
    case 'instagram':
      return `https://www.instagram.com/${h}`
    case 'tiktok':
      return `https://www.tiktok.com/@${h}`
    case 'x':
      return `https://x.com/${h}`
    case 'threads':
      return `https://www.threads.net/@${h}`
    case 'bluesky':
      return `https://bsky.app/profile/${h}`
    case 'facebook':
      return `https://www.facebook.com/${h}`
    case 'mastodon': {
      const [name, server] = handle.split('@')
      return `https://${server}/@${encodeURIComponent(name)}`
    }
    case 'reddit':
      return `https://www.reddit.com/user/${h}`
    case 'youtube':
      return `https://www.youtube.com/@${h}`
    case 'twitch':
      return `https://www.twitch.tv/${h}`
    case 'spotify':
      return `https://open.spotify.com/user/${h}`
    case 'lastfm':
      return `https://www.last.fm/user/${h}`
    case 'soundcloud':
      return `https://soundcloud.com/${h}`
    case 'bandcamp':
      return handle.endsWith('.bandcamp.com') ? `https://${h}` : `https://bandcamp.com/${h}`
  }
}

// What a bio and a setup can hold: short, and without links, which is most of what would make them
// worth spamming
export const BIO_MAX = 160
export const SETUP_MAX = 60
export const hasLink = (text: string) => /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|me|ly|xyz|app|shop|store|link)\b/i.test(text)
