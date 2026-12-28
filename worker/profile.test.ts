// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { testDB } from '../tests/d1'
import {
  head,
  item,
  parseRows,
  people,
  publish,
  rows,
  search,
  setAbout,
  setSections,
  settings,
  setDetails,
  setWho,
  sweep,
  unpublish,
  type ProfileRow,
} from './profile'
import { clearAbout, members, setHidden } from './admin'
import { block, follow } from './follow'
import { discogsSignIn, forget } from './account'
import { deviceAccount } from './devices'
import { push } from './sync'

const ME = { id: 42, username: 'Tadinada' }
const YOU = { id: 7, username: 'someone' }

async function account(db: ReturnType<typeof testDB>, who = ME) {
  const { device } = await discogsSignIn(db, who, true, 1000)
  return { device: device!, id: await deviceAccount(db, device!, 1000) }
}

const row = (kind: ProfileRow['kind'], key: string, value: unknown, updatedAt = 1000): ProfileRow => ({
  kind,
  key,
  value: JSON.stringify(value),
  updatedAt,
})
const record = (id: number, title: string, updatedAt = 1000) => row('item', String(id), { title, artist: 'Someone' }, updatedAt)

async function shared(db: ReturnType<typeof testDB>, who = ME) {
  const acc = await account(db, who)
  await setWho(db, acc.id, 'public')
  await setSections(db, acc.id, { collection: 'public' })
  await publish(db, acc.id, [record(1, 'Rumours'), record(2, 'Kind of Blue')])
  return acc
}

describe('what a profile shows', () => {
  it('keeps which details about each copy are shown, none to start with', async () => {
    const db = testDB()
    const { id } = await account(db)
    expect((await settings(db, id)).details).toEqual([])
    expect(await setDetails(db, id, ['rating', '3', '3', '5'])).toEqual(['rating', '3', '5'])
    expect((await settings(db, id)).details).toEqual(['rating', '3', '5'])
    // and it doesn't touch the rest of the profile
    expect((await settings(db, id)).sections.collection).toBe('off')
    await expect(setDetails(db, id, ['notes'])).rejects.toMatchObject({ status: 400 })
    await expect(setDetails(db, id, 'rating')).rejects.toMatchObject({ status: 400 })
  })

  it('starts private, with every section off', async () => {
    const db = testDB()
    const { id } = await account(db)
    expect(await head(db, 'tadinada')).toBeNull()
    expect(await settings(db, id)).toMatchObject({
      who: 'private',
      sections: { collection: 'off', wantlist: 'off', stats: 'off', year: 'off' },
    })
    // picking sections first doesn't open it
    await setSections(db, id, { collection: 'public' })
    await setDetails(db, id, ['rating'])
    expect(await head(db, 'tadinada')).toBeNull()
    expect((await settings(db, id)).who).toBe('private')
  })

  it('shows the name and picture once it is open, with whichever sections are on under them', async () => {
    const db = testDB()
    const { id } = await account(db)
    await setWho(db, id, 'public')
    expect(await head(db, 'tadinada')).toMatchObject({ username: 'tadinada', sections: [] })
    await setSections(db, id, { collection: 'public' })
    expect(await head(db, 'tadinada')).toMatchObject({ username: 'tadinada', sections: ['collection'] })
  })

  it('is found by username whichever way it is typed', async () => {
    const db = testDB()
    await shared(db)
    expect(await head(db, '  TADINADA ')).toMatchObject({ username: 'tadinada' })
    expect(await head(db, 'nobody')).toBeNull()
  })

  it("isn't served for an account the server hasn't tied to its Discogs user", async () => {
    const db = testDB()
    await db.prepare("INSERT INTO accounts (id, name, proof, created_at) VALUES ('old', 'tadinada', 'x', 0)").run()
    await setWho(db, 'old', 'public')
    await setSections(db, 'old', { collection: 'public' })
    expect(await head(db, 'tadinada')).toBeNull()
    await expect(rows(db, 'tadinada', 'collection', undefined)).rejects.toMatchObject({ status: 404 })
  })
})

describe('reading a section', () => {
  it('turns away a section that is off, and a section that is not one', async () => {
    const db = testDB()
    await shared(db)
    await expect(rows(db, 'tadinada', 'wantlist', undefined)).rejects.toMatchObject({ status: 404 })
    await expect(rows(db, 'tadinada', 'everything', undefined)).rejects.toMatchObject({ status: 400 })
  })

  it('pages through a long collection', async () => {
    const db = testDB()
    const { id } = await shared(db)
    // keys sort as text, so pad them the way the app will
    const many = Array.from({ length: 120 }, (_, i) => record(i, `Album ${i}`)).map((r) => ({ ...r, key: r.key.padStart(8, '0') }))
    await publish(db, id, many.slice(0, 100))
    await publish(db, id, many.slice(100))
    const first = await rows(db, 'tadinada', 'collection', undefined)
    expect(first.rows).toHaveLength(100)
    expect(first.more).toBe(true)
    const next = await rows(db, 'tadinada', 'collection', first.rows.at(-1)!.key)
    expect(next.more).toBe(false)
    expect(next.rows.length).toBeGreaterThan(0)
    const keys = new Set([...first.rows, ...next.rows].map((r) => r.key))
    expect(keys.size).toBe(first.rows.length + next.rows.length)
  })
})

describe('publishing', () => {
  it('keeps out rows for a section that is off', async () => {
    const db = testDB()
    const { id } = await shared(db)
    expect(await publish(db, id, [row('want', '9', { title: 'Wanted' })])).toEqual({ saved: 0 })
    await setSections(db, id, { wantlist: 'public' })
    expect(await publish(db, id, [row('want', '9', { title: 'Wanted' })])).toEqual({ saved: 1 })
    expect((await head(db, 'tadinada'))?.sections).toEqual(['collection', 'wantlist'])
  })

  it('keeps the newest version of a record and drops ones the owner no longer has', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await publish(db, id, [record(1, 'Rumours (2011 reissue)', 2000)])
    await publish(db, id, [record(1, 'Stale', 500)])
    const after = await rows(db, 'tadinada', 'collection', undefined)
    expect(JSON.parse(after.rows[0].value).title).toBe('Rumours (2011 reissue)')

    // a later pass that leaves out record 2: it isn't theirs any more
    await publish(db, id, [record(1, 'Rumours (2011 reissue)', 3000)])
    expect(await sweep(db, id, 'collection', 3000)).toEqual({ gone: 1 })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows.map((r) => r.key)).toEqual(['1'])
  })

  it('shows a record once when two devices have it added a moment apart', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await sweep(db, id, 'collection', 2000)
    const at = (key: string, title: string, updatedAt: number) => row('item', key, { title }, updatedAt)
    const keys = async () => (await rows(db, ME.username, 'collection', '')).rows.map((r) => r.key)
    // by the clock of the device it was added on, with a second copy added right after
    await publish(db, id, [at('2201779835323:0000000005', 'Dawn FM', 3000), at('2201779834000:0000000006', 'Dawn FM', 3000)])
    // by Discogs' time, from another device
    await publish(db, id, [at('2201779835000:0000000005', 'Dawn FM', 4000)])
    expect(await keys()).toEqual(['2201779834000:0000000006', '2201779835000:0000000005'])
    // the first device reloads: it sends Discogs' time too, then takes its own down
    await publish(db, id, [at('2201779835000:0000000005', 'Dawn FM', 5000)])
    await unpublish(db, id, 'collection', ['2201779835323:0000000005'])
    expect(await keys()).toEqual(['2201779834000:0000000006', '2201779835000:0000000005'])
  })

  it('gives one record by its key, only while the collection is shown', async () => {
    const db = testDB()
    const { id } = await shared(db)
    expect(await item(db, 'tadinada', '1')).toMatchObject({ key: '1' })
    expect(await item(db, 'tadinada', 'nope')).toBeNull()
    await setSections(db, id, { collection: 'off' })
    expect(await item(db, 'tadinada', '1')).toBeNull()
  })

  it('takes down rows by key, in that section only, many at a time', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setSections(db, id, { wantlist: 'public' })
    await publish(db, id, [row('want', '1', { title: 'Wanted' })])
    await publish(
      db,
      id,
      Array.from({ length: 150 }, (_, i) => record(100 + i, `Album ${i}`)),
    )
    const keys = Array.from({ length: 150 }, (_, i) => String(100 + i))
    expect(await unpublish(db, id, 'collection', ['1', ...keys])).toEqual({ gone: 151 })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows.map((r) => r.key)).toEqual(['2'])
    expect((await rows(db, 'tadinada', 'wantlist', undefined)).rows.map((r) => r.key)).toEqual(['1'])
    await expect(unpublish(db, id, 'collection', [42])).rejects.toThrow('Bad keys')
  })

  it('sweeps only the section it is given', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setSections(db, id, { wantlist: 'public' })
    await publish(db, id, [row('want', '9', { title: 'Wanted' }, 1000), row('about', 'about', { avatar: 'a.jpg' }, 1000)])
    await publish(db, id, [record(1, 'Rumours', 2000)])
    await sweep(db, id, 'collection', 2000)
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows.map((r) => r.key)).toEqual(['1'])
    expect((await rows(db, 'tadinada', 'wantlist', undefined)).rows.map((r) => r.key)).toEqual(['9'])
    expect(JSON.parse((await head(db, 'tadinada'))!.about!).avatar).toBe('a.jpg')
  })

  it('sends their Discogs picture once there is a profile, even with every section off', async () => {
    const db = testDB()
    const { id } = await account(db)
    expect(await publish(db, id, [row('about', 'about', { avatar: 'a.jpg' })])).toEqual({ saved: 0 })
    await setWho(db, id, 'unlisted')
    expect(await publish(db, id, [row('about', 'about', { avatar: 'a.jpg' })])).toEqual({ saved: 1 })
  })

  it('notes when it last heard from the owner', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await publish(db, id, [record(3, 'Blue')], 5000)
    expect((await settings(db, id)).publishedAt).toBe(5000)
    expect((await head(db, 'tadinada'))?.publishedAt).toBe(5000)
  })

  it('turns away rows it does not know', () => {
    expect(() => parseRows([{ kind: 'secret', key: '1', value: '{}', updatedAt: 1 }])).toThrow()
    expect(() => parseRows([{ kind: 'item', key: '', value: '{}', updatedAt: 1 }])).toThrow()
    expect(() => parseRows([{ kind: 'item', key: '1', value: 'x'.repeat(25_000), updatedAt: 1 }])).toThrow()
    expect(parseRows([{ kind: 'item', key: '1', value: '{}', updatedAt: 1 }])).toHaveLength(1)
  })
})

describe('finding someone', () => {
  const names = async (db: ReturnType<typeof testDB>, q?: string) => (await search(db, q)).found.map((f) => f.username)

  it('finds them by part of their name, best match first', async () => {
    const db = testDB()
    await shared(db)
    await shared(db, { id: 8, username: 'tad' })
    await shared(db, { id: 9, username: 'mrtadpole' })
    expect(await names(db, 'tad')).toEqual(['tad', 'tadinada', 'mrtadpole'])
    expect(await names(db, 'TAD')).toEqual(['tad', 'tadinada', 'mrtadpole'])
    expect(await names(db, 'nobody')).toEqual([])
  })

  it('finds from the first letter, and gives nothing for an empty search', async () => {
    const db = testDB()
    await shared(db)
    expect(await names(db)).toEqual([])
    expect(await names(db, '  ')).toEqual([])
    expect(await names(db, 't')).toEqual(['tadinada'])
  })

  it('says whether a signed-in viewer follows each one', async () => {
    const db = testDB()
    await shared(db)
    const you = await shared(db, YOU)
    expect((await search(db, 'tad')).found[0].following).toBeUndefined()
    expect((await search(db, 'tad', you.id)).found[0].following).toBe('none')
    await follow(db, you.id, 'tadinada')
    expect((await search(db, 'tad', you.id)).found[0].following).toBe('accepted')
  })

  it('leaves out an unlisted profile, which still works by link', async () => {
    const db = testDB()
    const { id } = await shared(db)
    expect((await settings(db, id)).who).toBe('public')
    await setWho(db, id, 'unlisted')
    expect(await names(db, 'tad')).toEqual([])
    expect(await head(db, 'tadinada')).toMatchObject({ username: 'tadinada' })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows).toHaveLength(2)
  })

  it('leaves out private profiles and accounts not tied to Discogs', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await db.prepare("INSERT INTO accounts (id, name, proof, discogs_id, created_at) VALUES ('old', 'tadpole', 'x', NULL, 0)").run()
    await setWho(db, 'old', 'public')
    await setSections(db, 'old', { collection: 'public' })
    expect(await names(db, 'tad')).toEqual(['tadinada'])
    // every section off still leaves the profile itself
    await setSections(db, id, { collection: 'off' })
    expect(await names(db, 'tad')).toEqual(['tadinada'])
    await setWho(db, id, 'private')
    expect(await names(db, 'tad')).toEqual([])
  })

  it('takes a name with wildcards in it literally', async () => {
    const db = testDB()
    await shared(db)
    expect(await names(db, '%%')).toEqual([])
    expect(await names(db, 'tad_nada')).toEqual([])
  })
})

describe('who a profile is for', () => {
  it('closes the link while it is private, and opens it again after', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setWho(db, id, 'private')
    expect(await head(db, 'tadinada')).toBeNull()
    await expect(rows(db, 'tadinada', 'collection', undefined)).rejects.toMatchObject({ status: 404 })
    expect((await search(db, 'tad')).found).toEqual([])

    await setWho(db, id, 'public')
    expect(await head(db, 'tadinada')).toMatchObject({ username: 'tadinada' })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows).toHaveLength(2)
  })

  it('keeps what was published while it was private', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setWho(db, id, 'private')
    await publish(db, id, [record(9, 'Added while private', 4000)])
    await setWho(db, id, 'unlisted')
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows).toHaveLength(3)
  })

  it('turns away anything that is not one of the four', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await expect(setWho(db, id, 'everyone')).rejects.toMatchObject({ status: 400 })
    await expect(setWho(db, id, true)).rejects.toMatchObject({ status: 400 })
  })
})

describe('hidden by an admin', () => {
  it('takes the profile off links and search, whoever its owner says it is for', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setHidden(db, id, true)
    expect(await head(db, 'tadinada')).toBeNull()
    await expect(rows(db, 'tadinada', 'collection', undefined)).rejects.toMatchObject({ status: 404 })
    expect((await search(db, 'tad')).found).toEqual([])
    // the owner can't bring it back by changing who it's for
    await setWho(db, id, 'public')
    expect(await head(db, 'tadinada')).toBeNull()
    expect((await settings(db, id)).hidden).toBe(true)

    await setHidden(db, id, false)
    expect(await head(db, 'tadinada')).toMatchObject({ username: 'tadinada' })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows).toHaveLength(2)
  })

  it('shows in the member list with what it was for', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await account(db, YOU)
    await setWho(db, id, 'unlisted')
    await setHidden(db, id, true)
    expect((await members(db)).map((m) => [m.name, m.profile, m.hidden])).toEqual([
      ['tadinada', 'unlisted', true],
      ['someone', 'private', false],
    ])
  })
})

describe('switching off and deleting', () => {
  it('deletes a section’s rows from the server when it goes off', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setSections(db, id, { collection: 'off' })
    expect((await head(db, 'tadinada'))?.sections).toEqual([])
    await setSections(db, id, { collection: 'public' })
    expect((await rows(db, 'tadinada', 'collection', undefined)).rows).toEqual([])
  })

  it('goes with the account', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await forget(db, id)
    expect(await db.prepare('SELECT COUNT(*) AS n FROM profile_rows').first()).toEqual({ n: 0 })
    expect(await db.prepare('SELECT COUNT(*) AS n FROM profiles').first()).toEqual({ n: 0 })
  })

  it('keeps profiles apart, and never mixes in what someone synced', async () => {
    const db = testDB()
    const mine = await shared(db)
    const yours = await shared(db, YOU)
    await publish(db, yours.id, [record(5, 'Yours only')])
    await push({ DB: db }, mine.id, [{ kind: 'play', key: 'p1', value: '{"secret":true}', updatedAt: 1, deleted: false }])

    const seen = (await rows(db, 'tadinada', 'collection', undefined)).rows
    expect(seen.map((r) => r.key)).toEqual(['1', '2'])
    expect(JSON.stringify(seen)).not.toContain('secret')
    expect((await rows(db, 'someone', 'collection', undefined)).rows.map((r) => r.key)).toEqual(['1', '2', '5'])
  })
})

describe('who follows them', () => {
  const THIRD = { id: 9, username: 'third' }
  const names = (r: { people: { username: string }[] }) => r.people.map((p) => p.username)

  it('names the people who can be found in Search, and counts the rest', async () => {
    const db = testDB()
    await shared(db)
    const you = await shared(db, YOU)
    const third = await shared(db, THIRD)
    await follow(db, you.id, 'tadinada', 1000)
    await follow(db, third.id, 'tadinada', 2000)
    expect(names(await people(db, 'tadinada', 'followers'))).toEqual(['third', 'someone'])

    // Link only and Private people chose not to be found, so they're only counted
    await setWho(db, third.id, 'unlisted')
    expect(await people(db, 'tadinada', 'followers')).toMatchObject({ people: [{ username: 'someone' }], more: 1 })
    // except to themselves
    expect(names(await people(db, 'tadinada', 'followers', third.id))).toEqual(['third', 'someone'])

    expect(names(await people(db, 'someone', 'following'))).toEqual(['tadinada'])
    await expect(people(db, 'tadinada', 'everyone')).rejects.toMatchObject({ status: 400 })
  })

  it("leaves out anyone the viewer blocked, and follows the profile's own rules", async () => {
    const db = testDB()
    const me = await shared(db)
    const you = await shared(db, YOU)
    const third = await shared(db, THIRD)
    await follow(db, you.id, 'tadinada')
    await follow(db, third.id, 'tadinada')
    await block(db, third.id, 'someone')
    expect(await people(db, 'tadinada', 'followers', third.id)).toMatchObject({ people: [{ username: 'third' }], more: 1 })

    // a Followers profile's lists are for its approved followers
    await setWho(db, me.id, 'followers')
    await expect(people(db, 'tadinada', 'followers')).rejects.toMatchObject({ status: 404 })
    expect(names(await people(db, 'tadinada', 'followers', you.id))).toEqual(['someone'])
    await setWho(db, me.id, 'private')
    await expect(people(db, 'tadinada', 'followers', you.id)).rejects.toMatchObject({ status: 404 })
  })
})

describe('what a profile says about its owner', () => {
  const about = (x: Record<string, unknown>) => ({ bio: '', setup: {}, ...x })

  it('keeps it, tidied, and shows it on the profile', async () => {
    const db = testDB()
    const { id } = await shared(db)
    expect(await settings(db, id)).toMatchObject({
      bio: '',
      setup: {},
      links: {},
      location: '',
      pronouns: '',
      pinned: null,
      playing: false,
    })
    const saved = await setAbout(
      db,
      id,
      about({
        bio: '  Mostly jazz.\r\n\n\n\nSome soul.  ',
        setup: { turntable: ' Technics SL-1200MK2 ', speakers: '' },
        links: { instagram: '@crate.digger', mastodon: 'https://mastodon.social/@vinyl', lastfm: '' },
        location: ' Portland ',
        pronouns: 'she/her',
        pinned: { id: 249504, title: 'Kind of Blue', artist: 'Miles Davis', thumb: 'https://i.discogs.com/a.jpg' },
        playing: true,
      }),
    )
    expect(saved).toEqual({
      bio: 'Mostly jazz.\n\nSome soul.',
      setup: { turntable: 'Technics SL-1200MK2' },
      links: { instagram: 'crate.digger', mastodon: 'vinyl@mastodon.social' },
      location: 'Portland',
      pronouns: 'she/her',
      pinned: { id: 249504, title: 'Kind of Blue', artist: 'Miles Davis', thumb: 'https://i.discogs.com/a.jpg' },
      playing: true,
    })
    expect(await settings(db, id)).toMatchObject(saved)
    const { playing: _, ...shown } = saved
    expect(await head(db, 'tadinada')).toMatchObject(shown)
  })

  it('turns away links, long text, and anything it does not know', async () => {
    const db = testDB()
    const { id } = await shared(db)
    const refused = (x: Record<string, unknown>) => expect(setAbout(db, id, about(x))).rejects.toMatchObject({ status: 400 })
    await refused({ bio: 'see https://spam.example' })
    await refused({ bio: 'visit www.spam' })
    await refused({ bio: 'buy at cheapvinyl.com' })
    await refused({ bio: 'x'.repeat(161) })
    await refused({ setup: { turntable: 'x'.repeat(61) } })
    await refused({ setup: { car: 'Volvo' } })
    await refused({ links: { myspace: 'tom' } })
    await refused({ links: { instagram: 'not a name!' } })
    await refused({ location: 'x'.repeat(41) })
    await refused({ pronouns: 'x'.repeat(21) })
    await refused({ pinned: { id: 'one', title: 'A', artist: 'B' } })
    // a picture that isn't one of Discogs' own is left off rather than refused
    expect(
      (await setAbout(db, id, about({ pinned: { id: 1, title: 'A', artist: 'B', thumb: 'https://evil.example/x.png' } }))).pinned,
    ).toEqual({
      id: 1,
      title: 'A',
      artist: 'B',
    })
    expect((await setAbout(db, id, about({ setup: { amp: 'Marantz\n2270' } }))).setup).toEqual({ amp: 'Marantz 2270' })
  })

  it('shows a locked Followers profile its bio and pronouns, and nothing else of it', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setAbout(db, id, about({ bio: 'Hi', pronouns: 'he/him', setup: { turntable: 'Rega P3' }, links: { x: 'me' }, location: 'Leeds' }))
    await setWho(db, id, 'followers')
    expect(await head(db, 'tadinada')).toMatchObject({
      locked: true,
      bio: 'Hi',
      pronouns: 'he/him',
      setup: {},
      links: {},
      location: '',
      pinned: null,
    })
  })

  it('keeps the record they last played off the profile unless they chose to show it', async () => {
    const db = testDB()
    const { id } = await shared(db)
    const sent = row('about', 'about', { avatar: 'a.jpg', playing: { item: { id: 1, title: 'A', artist: 'B' }, at: 5 } })
    await publish(db, id, [sent])
    expect(JSON.parse((await head(db, 'tadinada'))!.about!)).toEqual({ avatar: 'a.jpg' })
    await setAbout(db, id, about({ playing: true }))
    await publish(db, id, [{ ...sent, updatedAt: 2000 }])
    expect(JSON.parse((await head(db, 'tadinada'))!.about!).playing).toMatchObject({ at: 5 })
  })

  it('can be cleared by an admin, and says so in the member list', async () => {
    const db = testDB()
    const { id } = await shared(db)
    await setAbout(db, id, about({ bio: 'Hi', links: { x: 'me' } }))
    expect((await members(db)).find((m) => m.id === id)?.about).toBe(true)
    await clearAbout(db, id)
    expect(await settings(db, id)).toMatchObject({ bio: '', setup: {}, links: {} })
    expect((await members(db)).find((m) => m.id === id)?.about).toBe(false)
  })
})
