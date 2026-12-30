import type { Section, Sections, Who } from '../../worker/profile'
import { db } from '../db/db'
import {
  CloudError,
  type About,
  type CloudApi,
  type DeviceInfo,
  type GuestReader,
  type HouseholdRow,
  type HouseholdState,
  type HouseholdStylus,
  type PasskeyInfo,
  type ProfileReader,
} from './cloudApi'
import { lastPlayed, localProfile } from './profile'
import { localDate } from './time'

const DEMO_USER = 'demo'
// what the sample profile says about itself
export const DEMO_ABOUT: About = {
  bio: 'Mostly jazz and 70s soul, with a soft spot for whatever the shop is playing when I walk in.',
  setup: {
    turntable: 'Technics SL-1200MK2',
    cartridge: 'Audio-Technica VM540ML',
    preamp: 'Schiit Mani 2',
    amp: 'Yamaha A-S501',
    speakers: 'KEF LS50',
  },
  links: { instagram: 'platter.demo', lastfm: 'platterdemo', bandcamp: 'platterdemo' },
  location: 'Somewhere with good shops',
  pronouns: '',
  pinned: null, // the first record in the sample collection, once it's loaded
  playing: true,
}
// who the demo follows, and lives with once their invitation is accepted
const FRIEND = { username: 'sam', about: null, since: Date.now() - 50 * 86_400_000 }
const PAGE = 100 // as the server pages a profile
// as worker/profile has them, which is server code
const SECTIONS: Section[] = ['collection', 'wantlist', 'stats', 'year']
const KINDS: Record<Section, string> = { collection: 'item', wantlist: 'want', stats: 'stats', year: 'year' }
import { deviceKind, deviceName } from './deviceName'

// the demo's own link is answered by the page it opens (see Guest)
const guests = () => import('../demo/guests')
const nobody = async () => {
  throw new Error('Not in the demo')
}
const noGuests: GuestReader = { guestRecords: nobody, guestState: nobody, askGuest: nobody, unaskGuest: nobody }

// The account page in the demo: a couple of devices and a passkey, kept in memory, with nothing sent
export function demoCloudApi(): CloudApi {
  const now = Date.now()
  let devices: DeviceInfo[] = [
    { id: 'this', name: deviceName(), kind: deviceKind(), createdAt: now - 40 * 86_400_000, lastSeenAt: now, current: true },
    {
      id: 'phone',
      name: 'Safari on iPhone',
      kind: 'phone',
      createdAt: now - 90 * 86_400_000,
      lastSeenAt: now - 3 * 3_600_000,
      current: false,
    },
  ]
  let passkeys: PasskeyInfo[] = [
    { id: 'demo', name: 'Safari on iPhone', createdAt: now - 90 * 86_400_000, lastUsedAt: now - 30 * 86_400_000, alone: false },
  ]
  let password = false
  let passwordAlone = false
  let sections: Sections = { collection: 'public', wantlist: 'off', stats: 'off', year: 'off' }
  let who: Who = 'public'
  let details: string[] = []
  let reserved = 2 // from the top of the sample wantlist
  const freed = new Set<number>()
  // an invitation to try a household with. Accepting it brings in a housemate's records.
  let home: HouseholdState = {
    members: [],
    sent: [],
    invites: [{ id: 'sam', username: 'sam', picture: null, since: now - 2 * 86_400_000 }],
    sharing: { details: [], hiddenCrates: [] },
  }
  let theirs: HouseholdRow[] = []
  const housemate = (username: string, you: boolean, records: number) => ({
    username,
    picture: null,
    joinedAt: you ? Date.now() : now - 2 * 86_400_000,
    seq: records,
    records,
    publishedAt: Date.now(),
    you,
    stylus: you ? null : now,
  })
  // the housemate plays something every few days
  const day = (ago: number) => localDate(now - ago * 86_400_000)
  let stylus: HouseholdStylus = {
    fitted: null,
    lifespan: 1000,
    people: [{ username: 'sam', days: Object.fromEntries([1, 4, 5, 9, 12, 18, 24].map((n) => [day(n), [2400 + n * 60, 1]])) }],
  }
  const alone = () => home.members.length < 2 && !home.sent.length
  const pause = () => new Promise<void>((r) => setTimeout(r, 300))
  const nothing = async () => {
    await pause()
    return {}
  }
  return {
    pull: async () => ({ rows: [], seq: 0, more: false, off: [] }),
    push: async () => ({ seq: 0, seqs: [] }),
    pair: async () => ({ code: 'ABC-DEF', expiresAt: Date.now() + 600_000 }),
    password: async (_proof, login) => {
      await pause()
      password = true
      passwordAlone = Boolean(login)
      return {}
    },
    keepWithPassword: nothing,
    replaceLogin: nothing,
    setOff: async (off) => ({ off }),
    leave: nothing,
    forget: nothing,
    account: async () => ({
      name: 'demo',
      password,
      alone: passwordAlone,
      passkeys: passkeys.length,
      admin: false,
      badges: [],
      requests: 0,
      invites: home.invites.length,
    }),
    devices: async () => ({ devices }),
    renameDevice: async (id, name) => {
      devices = devices.map((d) => (d.id === id ? { ...d, name } : d))
      return {}
    },
    removeDevice: async (id) => {
      await pause()
      devices = devices.filter((d) => d.id !== id)
      return {}
    },
    passkeyOptions: async () => {
      throw new Error('Not in the demo')
    },
    registerPasskey: async () => {
      throw new Error('Not in the demo')
    },
    passkeys: async () => ({ passkeys }),
    renamePasskey: async (id, name) => {
      passkeys = passkeys.map((p) => (p.id === id ? { ...p, name } : p))
      return {}
    },
    removePasskey: async (id) => {
      await pause()
      passkeys = passkeys.filter((p) => p.id !== id)
      return {}
    },
    keepWithPasskey: async (id, login) => {
      await pause()
      passkeys = passkeys.map((p) => (p.id === id ? { ...p, alone: Boolean(login) } : p))
      return {}
    },
    profileSettings: async () => ({
      sections,
      publishedAt: now - 3_600_000,
      who,
      hidden: false,
      details,
      ...DEMO_ABOUT,
    }),
    setAbout: async (about) => {
      await pause()
      return about
    },
    setGifts: async (on) => ({ gifts: on }),
    reservedGifts: async () => {
      await pause()
      return { releases: (await db.wants.limit(reserved).toArray()).map((w) => w.releaseId).filter((id) => !freed.has(id)) }
    },
    clearGifts: async (release) => {
      await pause()
      if (release) freed.add(release)
      else reserved = 0
      return {}
    },
    setDetails: async (next) => {
      await pause()
      details = next
      return { details }
    },
    setSections: async (next) => {
      await pause()
      sections = { ...sections, ...next }
      return { sections }
    },
    setWho: async (next) => {
      await pause()
      who = next
      return { who }
    },
    publishProfile: async (rows) => ({ saved: rows.length }),
    sweepProfile: async () => ({ gone: 0 }),
    unpublishProfile: async (_section, keys) => ({ gone: keys.length }),
    // profiles are read by demoReader, below
    profile: async () => {
      throw new Error('Not in the demo')
    },
    profileRows: async () => ({ rows: [], more: false }),
    profileItem: async () => {
      throw new Error('Not in the demo')
    },
    searchProfiles: async () => ({ found: [] }),
    profilePeople: async () => ({ people: [], more: 0 }),
    gifts: async () => ({ taken: [], mine: [], gone: [] }),
    reserveGift: async () => ({ taken: [], mine: [], gone: [] }),
    takeBackGift: async () => ({ taken: [], mine: [], gone: [] }),
    ...noGuests,
    startGuests: async () => (await guests()).start(),
    sendGuestRecords: async (_page, records) => (await guests()).addRecords(records),
    guestRequests: async () => (await guests()).requests(),
    answerGuest: async (record, state) => (await guests()).answer(record, state),
    endGuests: async () => (await guests()).end(),
    guestCode: async () => ({ code: (await guests()).DEMO_CODE }),
    replaceGuestCode: async () => ({ code: (await guests()).DEMO_CODE }),
    follow: async () => ({ status: 'accepted' }),
    unfollow: nothing,
    respondFollow: nothing,
    removeFollower: nothing,
    block: nothing,
    unblock: nothing,
    follows: async () => ({ followers: [], following: [FRIEND], requests: [], blocked: [] }),
    feed: async () => ({ items: [], more: false }),
    household: async () => home,
    householdRows: async (username, after) => ({ rows: username === DEMO_USER || after ? [] : theirs, seq: theirs.length, more: false }),
    inviteHousemate: async (username) => {
      await pause()
      const members = home.members.length ? home.members : [housemate(DEMO_USER, true, await db.collection.count())]
      const sent = home.sent.filter((s) => s.username !== username.toLowerCase())
      home = { ...home, members, sent: [...sent, { username: username.toLowerCase(), since: Date.now() }] }
      return {}
    },
    cancelInvite: async (username) => {
      await pause()
      home = { ...home, sent: home.sent.filter((s) => s.username !== username) }
      if (alone()) home = { ...home, members: [] }
      return {}
    },
    respondHousehold: async (id, accept) => {
      await pause()
      home = { ...home, invites: home.invites.filter((i) => i.id !== id) }
      if (!accept) return {}
      const { DEMO_HOUSEMATE, housemateRows } = await import('../demo/household')
      theirs = housemateRows()
      home = {
        ...home,
        members: [housemate(DEMO_HOUSEMATE, false, theirs.length), housemate(DEMO_USER, true, await db.collection.count())],
        sent: [],
      }
      return {}
    },
    leaveHousehold: async () => {
      await pause()
      home = { ...home, members: [], sent: [] }
      return {}
    },
    removeHousemate: nothing,
    makeOwner: nothing,
    setSharing: async (sharing) => {
      await pause()
      home = { ...home, sharing }
      return sharing
    },
    publishHousehold: async (rows) => ({ saved: rows.length }),
    householdStylus: async () => stylus,
    saveStylus: async ({ on, settings }) => {
      if (on === undefined && !settings) return {} // yours are counted from the log
      await pause()
      if (on !== false && settings) stylus = { ...stylus, ...settings }
      home = { ...home, members: home.members.map((m) => (m.you ? { ...m, stylus: on === false ? null : Date.now() } : m)) }
      return {}
    },
    members: async () => ({ members: [] }),
    setBadge: async () => ({ badges: [] }),
    clearWaysIn: nothing,
    hideProfile: async (_member, on) => ({ hidden: on }),
    clearAbout: nothing,
    badges: async () => ({ badges: [] }),
    createBadge: async (label, color, icon) => ({ id: label, label, color, icon, members: 0 }),
    editBadge: nothing,
    deleteBadge: nothing,
    moveBadge: nothing,
    deleteMember: nothing,
  }
}

// The demo's own profile, made on the spot from the sample collection with the demo's current
// settings, so View profile shows what a profile looks like. Anyone else's comes from the server.
export function demoReader(
  server: ProfileReader,
  current: () => { sections: Sections; who: Who; details: string[]; about: About },
): ProfileReader {
  const mine = (username: string) => username.trim().toLowerCase() === DEMO_USER
  const rows = async () => {
    const { sections, details } = current()
    // the demo's code is only loaded for the demo, and is already in by now
    const { DEMO_FIELDS } = await import('../demo/backend')
    const fields = [...DEMO_FIELDS].sort((a, b) => a.position - b.position)
    return localProfile(sections, details.length ? { details, fields } : undefined)
  }
  const missing = () => new CloudError(404, 'No profile here')
  // a friend with a wantlist to reserve gifts from
  const isFriend = (username: string) => username.trim().toLowerCase() === FRIEND.username
  const friend = () => import('../demo/friend')
  return {
    ...server,
    profile: async (username) => {
      if (isFriend(username)) return (await friend()).friendProfile()
      if (!mine(username)) return server.profile(username)
      const { sections, who } = current()
      if (who === 'private') throw missing()
      const on = SECTIONS.filter((s) => sections[s] === 'public')
      return {
        username: DEMO_USER,
        locked: false,
        badges: [],
        memberSince: Date.now() - 60 * 24 * 60 * 60_000,
        publishedAt: Date.now(),
        sections: on,
        about: JSON.stringify({
          ...(on.includes('collection') ? { records: await db.collection.count() } : {}),
          ...(current().about.playing ? { playing: await lastPlayed() } : {}),
        }),
        followers: 0,
        following: 1,
        gifts: false, // yours, so there's nothing to reserve
        ...current().about,
      }
    },
    profileRows: async (username, section, after) => {
      if (isFriend(username)) return { rows: section === 'wantlist' && !after ? (await friend()).friendWants() : [], more: false }
      if (!mine(username)) return server.profileRows(username, section, after)
      if (current().who === 'private' || current().sections[section] !== 'public') throw missing()
      const all = (await rows())
        .filter((r) => r.kind === KINDS[section] && (!after || r.key > after))
        .sort((a, b) => (a.key < b.key ? -1 : 1))
      return { rows: all.slice(0, PAGE).map((r) => ({ ...r, updatedAt: Date.now() })), more: all.length > PAGE }
    },
    profileItem: async (username, key) => {
      if (!mine(username)) return server.profileItem(username, key)
      const found = (await rows()).find((r) => r.kind === 'item' && r.key === key)
      if (!found) throw missing()
      return { key, value: found.value }
    },
    searchProfiles: async (q) => {
      if (!FRIEND.username.includes(q.trim().toLowerCase())) return server.searchProfiles(q)
      const { found } = await server.searchProfiles(q).catch(() => ({ found: [] }))
      return { found: [{ ...FRIEND, publishedAt: Date.now() }, ...found.filter((f) => f.username !== FRIEND.username)] }
    },
    profilePeople: async (username, list) => {
      if (mine(username)) return { people: list === 'following' ? [FRIEND] : [], more: 0 }
      return isFriend(username) ? { people: [], more: 0 } : server.profilePeople(username, list)
    },
    gifts: async (username) => (isFriend(username) ? (await friend()).friendGifts() : server.gifts(username)),
    reserveGift: async (username, key) => (isFriend(username) ? (await friend()).reserve(key) : server.reserveGift(username, key)),
    takeBackGift: async (username, release) =>
      isFriend(username) ? (await friend()).takeBack(release) : server.takeBackGift(username, release),
  }
}
