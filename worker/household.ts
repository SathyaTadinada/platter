// Households: people who live together, each with their own Discogs collection, who see each other's
// records beside their own. Joining takes an invitation and a yes, and everyone in a household sees what
// the others share. It has nothing to do with profiles: a Private one can be in a household.
//
// Each member's devices send a copy of their collection, numbered by the member's seq as it changes, so
// the others only ask for what's new. Nobody outside the household can read any of it, and it's deleted
// when its owner leaves.

import { blockedEither, idOf, pictureOnly, tied } from './follow'
import { newId } from './crypto'
import { parseDetails } from './profile'
import { count, MAX_PUSH, parseCursor, parseId, readJson, SyncError, type DB } from './shared'

export const MAX_MEMBERS = 6
const INVITED_FOR = 14 * 24 * 60 * 60_000 // then it's as if it was never sent
const MAX_ROWS = 500 // one page of someone's records
const MAX_VALUE = 20_000
const MAX_CRATES = 500
const MAX_DAYS = 20_000

export type Housemate = {
  username: string
  picture: string | null
  joinedAt: number
  seq: number
  records: number
  publishedAt: number | null
  you: boolean
  stylus: number | null // when their part of the shared stylus last changed, or null if they don't share it
}
// Which details go with each record ('rating' and Discogs field ids), and the crates left out
export type Sharing = { details: string[]; hiddenCrates: number[] }
export type HouseholdState = {
  members: Housemate[] // the owner first, who can remove the others or hand it on, then longest in it. Empty without a household.
  sent: { username: string; since: number }[] // invited to it, and not answered yet
  invites: { id: string; username: string; picture: string | null; since: number }[] // to you
  sharing: Sharing
}
export type StylusDays = Record<string, [seconds: number, plays: number]> // by day, "2026-12-25"
// price is in currency, since people in a household can use different ones. until is when it was replaced.
type StylusInfo = { name?: string; price?: number; currency?: string }
export type StylusDetails = StylusInfo & { past?: (StylusInfo & { since?: number; until: number })[] }
export type StylusSet = { fitted: number | null; lifespan: number; details?: StylusDetails }
export type HouseholdStylus = StylusSet & { people: { username: string; days: StylusDays }[] } // the others who share it
export type HouseholdRow = { key: string; value: string | null }

// ---- reading ----

const householdOf = async (db: DB, account: string) =>
  (await db.prepare('SELECT household FROM household_members WHERE account = ?1').bind(account).first<{ household: string }>())
    ?.household ?? null

const avatarOf = (about: string | null) => (JSON.parse(pictureOnly(about) ?? '{}') as { avatar?: string }).avatar ?? null

export async function state(db: DB, me: string, now = Date.now()): Promise<HouseholdState> {
  await expire(db, now)
  const household = await householdOf(db, me)
  const [members, sent, invites, sharing] = await Promise.all([
    db
      .prepare(
        `SELECT m.account, a.name, m.picture, m.joined_at, m.seq, m.records, m.published_at, s.updated_at AS stylus
         FROM household_members m JOIN accounts a ON a.id = m.account LEFT JOIN household_stylus s ON s.account = m.account
         WHERE m.household = ?1 ORDER BY m.owner DESC, m.joined_at, m.account`,
      )
      .bind(household ?? '')
      .all<{
        account: string
        name: string
        picture: string | null
        joined_at: number
        seq: number
        records: number
        published_at: number | null
        stylus: number | null
      }>(),
    db
      .prepare(
        `SELECT a.name AS username, i.created_at AS since FROM household_invites i JOIN accounts a ON a.id = i.account
         WHERE i.household = ?1 ORDER BY i.created_at, a.name`,
      )
      .bind(household ?? '')
      .all<{ username: string; since: number }>(),
    db
      .prepare(
        `SELECT i.household AS id, a.name AS username, i.created_at AS since,
           (SELECT value FROM profile_rows r JOIN profiles p ON p.account = r.account AND p.visibility <> 'private' AND p.hidden = 0
            WHERE r.account = a.id AND r.kind = 'about' AND r.key = 'about') AS about
         FROM household_invites i JOIN accounts a ON a.id = i.invited_by WHERE i.account = ?1 ORDER BY i.created_at DESC`,
      )
      .bind(me)
      .all<{ id: string; username: string; since: number; about: string | null }>(),
    db
      .prepare('SELECT details, hidden_crates FROM household_sharing WHERE account = ?1')
      .bind(me)
      .first<{ details: string; hidden_crates: string }>(),
  ])
  return {
    members: members.results.map((m) => ({
      username: m.name,
      picture: m.picture,
      joinedAt: m.joined_at,
      seq: m.seq,
      records: m.records,
      publishedAt: m.published_at,
      you: m.account === me,
      stylus: m.stylus,
    })),
    sent: sent.results.map(({ username, since }) => ({ username, since })),
    invites: invites.results.map(({ id, username, since, about }) => ({ id, username, since, picture: avatarOf(about) })),
    sharing: {
      details: readJson(sharing?.details, parseDetails, []),
      hiddenCrates: readJson(sharing?.hidden_crates, parseCrates, []),
    },
  }
}

// How many invitations are waiting, for the account page
export const invitesWaiting = (db: DB, me: string) => count(db, 'SELECT COUNT(*) AS n FROM household_invites WHERE account = ?1', me)

// What a housemate has changed since a seq, oldest first. Your own too, for a new device to find out
// what the others have already sent.
export async function rows(
  db: DB,
  me: string,
  username: unknown,
  after: unknown,
): Promise<{ rows: HouseholdRow[]; seq: number; more: boolean }> {
  const from = parseCursor(after)
  const them = await idOf(db, username)
  const theirs =
    them &&
    (await db
      .prepare(
        `SELECT m.seq FROM household_members m JOIN household_members y ON y.household = m.household AND y.account = ?1
         WHERE m.account = ?2`,
      )
      .bind(me, them)
      .first<{ seq: number }>())
  if (!theirs) throw new SyncError(404, 'Not in your household')
  const { results } = await db
    .prepare('SELECT key, value, seq FROM household_rows WHERE account = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3')
    .bind(them, from, MAX_ROWS)
    .all<{ key: string; value: string | null; seq: number }>()
  const more = results.length === MAX_ROWS
  return {
    rows: results.map(({ key, value }) => ({ key, value })),
    // read before the rows, so anything sent in between is asked for again rather than missed
    seq: more ? results.at(-1)!.seq : Math.max(from, theirs.seq),
    more,
  }
}

// ---- inviting and joining ----

// A household of one with nobody invited isn't one, and neither is one that everybody has left
async function tidy(db: DB, household: string) {
  const alone = `(SELECT COUNT(*) FROM household_members WHERE household = ?1) < 2
    AND NOT EXISTS (SELECT 1 FROM household_invites WHERE household = ?1)`
  await db.batch([
    db
      .prepare(
        `DELETE FROM household_invites WHERE household = ?1
         AND NOT EXISTS (SELECT 1 FROM household_members WHERE household = ?1)`,
      )
      .bind(household),
    db
      .prepare(`DELETE FROM household_rows WHERE account IN (SELECT account FROM household_members WHERE household = ?1) AND ${alone}`)
      .bind(household),
    db
      .prepare(`DELETE FROM household_stylus WHERE account IN (SELECT account FROM household_members WHERE household = ?1) AND ${alone}`)
      .bind(household),
    db.prepare(`DELETE FROM household_members WHERE household = ?1 AND ${alone}`).bind(household),
  ])
}

async function dropInvite(db: DB, household: string, account: string) {
  await db.prepare('DELETE FROM household_invites WHERE household = ?1 AND account = ?2').bind(household, account).run()
  await tidy(db, household)
}

// Invitations nobody answered, everyone's, so records sent ahead go even if whoever sent them never comes back
async function expire(db: DB, now: number) {
  const old = 'created_at < ?1'
  const { results } = await db
    .prepare(`SELECT household FROM household_invites WHERE ${old}`)
    .bind(now - INVITED_FOR)
    .all<{ household: string }>()
  if (!results.length) return
  await db
    .prepare(`DELETE FROM household_invites WHERE ${old}`)
    .bind(now - INVITED_FOR)
    .run()
  for (const household of new Set(results.map((r) => r.household))) await tidy(db, household)
}

// Whether someone in a household has blocked this person, or the other way round. Joining would show
// them each other's records, whoever did the inviting.
const BLOCKED_IN = `EXISTS (SELECT 1 FROM household_members x JOIN blocks b
  ON (b.blocker = x.account AND b.blocked = ?2) OR (b.blocker = ?2 AND b.blocked = x.account) WHERE x.household = ?1)`
const blockedIn = async (db: DB, household: string, them: string) =>
  Boolean((await db.prepare(`SELECT ${BLOCKED_IN} AS x`).bind(household, them).first<{ x: number }>())?.x)

export async function invite(db: DB, me: string, username: unknown, now = Date.now()) {
  await tied(db, me)
  const them = await idOf(db, username)
  // someone who blocked you looks the same as nobody at all
  if (!them || them === me || (await blockedEither(db, me, them))) throw new SyncError(404, 'No such member')
  const current = await householdOf(db, me)
  if (current && (await householdOf(db, them)) === current) return
  if (current && (await blockedIn(db, current, them))) throw new SyncError(404, 'No such member')
  const household = current ?? newId()
  if (!current) {
    await db
      .prepare('INSERT INTO household_members (account, household, joined_at) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING')
      .bind(me, household, now)
      .run()
  }
  const r = await db
    .prepare(
      `INSERT INTO household_invites (household, account, invited_by, created_at)
       SELECT m.household, ?2, ?1, ?3 FROM household_members m
       WHERE m.account = ?1 AND (SELECT COUNT(*) FROM household_members x WHERE x.household = m.household)
         + (SELECT COUNT(*) FROM household_invites i WHERE i.household = m.household AND i.account <> ?2) < ${MAX_MEMBERS}
       ON CONFLICT DO UPDATE SET created_at = excluded.created_at`,
    )
    .bind(me, them, now)
    .run()
  if (!r.meta.changes) throw new SyncError(409, 'Your household is full')
}

// Anyone in the household can take an invitation back
export async function cancelInvite(db: DB, me: string, username: unknown) {
  const [household, them] = await Promise.all([householdOf(db, me), idOf(db, username)])
  if (household && them) await dropInvite(db, household, them)
}

export async function respond(db: DB, me: string, invitation: unknown, accept: boolean, now = Date.now()) {
  const id = parseId(invitation, 'invitation')
  await expire(db, now)
  const invited = await db.prepare('SELECT 1 AS x FROM household_invites WHERE household = ?1 AND account = ?2').bind(id, me).first()
  if (!invited) throw new SyncError(404, 'No such invitation')
  if (!accept) return dropInvite(db, id, me)
  // someone in it has been blocked since, so it's as good as taken back
  if (await blockedIn(db, id, me)) {
    await dropInvite(db, id, me)
    throw new SyncError(404, 'No such invitation')
  }
  const current = await householdOf(db, me)
  if (current && current !== id) {
    const others = await db.prepare('SELECT 1 AS x FROM household_members WHERE household = ?1 AND account <> ?2').bind(current, me).first()
    if (others) throw new SyncError(409, 'Leave your household first')
    // nobody has joined it yet, so it was only invitations
    await leave(db, me)
  }
  const [joined] = await db.batch([
    db
      .prepare(
        `INSERT INTO household_members (account, household, joined_at)
         SELECT ?2, ?1, ?3 WHERE EXISTS (SELECT 1 FROM household_invites WHERE household = ?1 AND account = ?2)
           AND (SELECT COUNT(*) FROM household_members WHERE household = ?1) < ${MAX_MEMBERS} AND NOT ${BLOCKED_IN}
         ON CONFLICT DO NOTHING`,
      )
      .bind(id, me, now),
    db.prepare('DELETE FROM household_invites WHERE household = ?1 AND account = ?2').bind(id, me),
  ])
  if (!joined.meta.changes) throw new SyncError(409, 'That household is full')
}

// ---- leaving ----

// Whoever it was handed to, or else whoever has been in it longest
const OWNER = 'SELECT account FROM household_members WHERE household = ?1 ORDER BY owner DESC, joined_at, account LIMIT 1'

// Someone else in the household, if you own it. Otherwise it's turned down.
async function byOwner(db: DB, me: string, username: unknown) {
  const [household, them] = await Promise.all([householdOf(db, me), idOf(db, username)])
  if (!household || !them || (await householdOf(db, them)) !== household) throw new SyncError(404, 'Not in your household')
  const owner = await db.prepare(OWNER).bind(household).first<{ account: string }>()
  if (owner?.account !== me || them === me) throw new SyncError(403, 'Not allowed')
  return { household, them }
}

// Takes what they shared with them. An invitation stays when the one who sent it goes, since it's to the
// household, but shows as from someone still in it.
export async function leave(db: DB, me: string) {
  const household = await householdOf(db, me)
  if (!household) return
  await db.batch([
    db.prepare('DELETE FROM household_rows WHERE account = ?1').bind(me),
    db.prepare('DELETE FROM household_stylus WHERE account = ?1').bind(me),
    db.prepare('DELETE FROM household_members WHERE account = ?1').bind(me),
    db
      .prepare(
        `UPDATE household_invites SET invited_by = (${OWNER})
         WHERE household = ?1 AND invited_by = ?2 AND EXISTS (SELECT 1 FROM household_members WHERE household = ?1)`,
      )
      .bind(household, me),
  ])
  await tidy(db, household)
}

export async function remove(db: DB, me: string, username: unknown) {
  await leave(db, (await byOwner(db, me, username)).them)
}

export async function makeOwner(db: DB, me: string, username: unknown) {
  const { household, them } = await byOwner(db, me, username)
  await db.prepare('UPDATE household_members SET owner = (account = ?2) WHERE household = ?1').bind(household, them).run()
}

// After one blocks the other: no invitations between them, and whoever did the blocking leaves a
// household they were both in
export async function partWays(db: DB, me: string, them: string) {
  const { results } = await db
    .prepare(
      `SELECT household FROM household_invites WHERE (account = ?1 AND household = (SELECT household FROM household_members WHERE account = ?2))
         OR (account = ?2 AND household = (SELECT household FROM household_members WHERE account = ?1))`,
    )
    .bind(me, them)
    .all<{ household: string }>()
  for (const { household } of results) {
    await db.prepare('DELETE FROM household_invites WHERE household = ?1 AND account IN (?2, ?3)').bind(household, me, them).run()
    await tidy(db, household)
  }
  const mine = await householdOf(db, me)
  if (mine && mine === (await householdOf(db, them))) await leave(db, me)
}

// Everything about someone whose account is going
export async function forgetHousehold(db: DB, account: string) {
  await leave(db, account)
  const { results } = await db
    .prepare('SELECT household FROM household_invites WHERE account = ?1')
    .bind(account)
    .all<{ household: string }>()
  await db.batch([
    db.prepare('DELETE FROM household_invites WHERE account = ?1').bind(account),
    db.prepare('DELETE FROM household_sharing WHERE account = ?1').bind(account),
  ])
  for (const { household } of results) await tidy(db, household)
}

// ---- sharing ----

function parseCrates(x: unknown): number[] {
  if (!Array.isArray(x) || x.length > MAX_CRATES || !x.every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new SyncError(400, 'Bad crates')
  }
  return [...new Set(x as number[])]
}

// The server only keeps the choice, so every device sends the same
export async function setSharing(db: DB, me: string, input: unknown): Promise<Sharing> {
  const x = (input ?? {}) as Record<string, unknown>
  const sharing = { details: parseDetails(x.details), hiddenCrates: parseCrates(x.hiddenCrates) }
  await db
    .prepare(
      `INSERT INTO household_sharing (account, details, hidden_crates) VALUES (?1, ?2, ?3)
       ON CONFLICT (account) DO UPDATE SET details = excluded.details, hidden_crates = excluded.hidden_crates`,
    )
    .bind(me, JSON.stringify(sharing.details), JSON.stringify(sharing.hiddenCrates))
    .run()
  return sharing
}

export function parseRows(x: unknown): HouseholdRow[] {
  if (!Array.isArray(x) || x.length > MAX_PUSH) throw new SyncError(400, 'Bad rows')
  return x.map((r: HouseholdRow) => {
    const ok =
      r &&
      typeof r.key === 'string' &&
      /^\d{1,16}$/.test(r.key) &&
      (r.value === null || (typeof r.value === 'string' && r.value.length <= MAX_VALUE))
    if (!ok) throw new SyncError(400, 'Bad row')
    return { key: r.key, value: r.value }
  })
}

// Saves what changed, for whoever is in the household or invited to it, so it's there the moment they
// join. They can't read it before that (see rows), and tidy deletes it if nobody does. A row that's the
// same as before isn't written again, so another device sending what this one already has costs nothing.
export async function publish(
  db: DB,
  me: string,
  input: HouseholdRow[],
  pictureUrl?: unknown,
  now = Date.now(),
): Promise<{ saved: number }> {
  const household = await householdOf(db, me)
  const others =
    household &&
    (await db
      .prepare(
        `SELECT 1 AS x FROM household_members WHERE household = ?1 AND account <> ?2
         UNION ALL SELECT 1 FROM household_invites WHERE household = ?1 LIMIT 1`,
      )
      .bind(household, me)
      .first())
  if (!others) throw new SyncError(409, 'Nobody to share with')
  const picture = typeof pictureUrl === 'string' && pictureUrl.startsWith('https://') && pictureUrl.length <= 500 ? pictureUrl : null
  const n = input.length
  // everything gets the next number up, in one transaction, so nobody reads half a push. Another device
  // can leave just before it, and then nothing is saved.
  const seq = (i: number) => `(SELECT seq FROM household_members WHERE account = ?1) - ${n - 1 - i}`
  const results = await db.batch([
    db
      .prepare(
        `UPDATE household_members SET seq = seq + ?2, picture = COALESCE(?3, picture), published_at = ?4
         WHERE account = ?1`,
      )
      .bind(me, n, picture, now),
    ...input.map((r, i) =>
      r.value === null
        ? db
            .prepare(`UPDATE household_rows SET value = NULL, seq = ${seq(i)} WHERE account = ?1 AND key = ?2 AND value IS NOT NULL`)
            .bind(me, r.key)
        : db
            .prepare(
              `INSERT INTO household_rows (account, key, value, seq)
               SELECT ?1, ?2, ?3, seq - ${n - 1 - i} FROM household_members WHERE account = ?1
               ON CONFLICT (account, key) DO UPDATE SET value = excluded.value, seq = excluded.seq
               WHERE household_rows.value IS NOT excluded.value`,
            )
            .bind(me, r.key, r.value),
    ),
    db
      .prepare(
        `UPDATE household_members SET records = (SELECT COUNT(*) FROM household_rows WHERE account = ?1 AND value IS NOT NULL)
         WHERE account = ?1`,
      )
      .bind(me),
  ])
  if (!results[0].meta.changes) throw new SyncError(409, 'Nobody to share with')
  return { saved: results.slice(1, -1).reduce((sum, r) => sum + r.meta.changes, 0) }
}

// ---- the stylus ----

const SHARERS = `SELECT s.account FROM household_stylus s JOIN household_members m ON m.account = s.account
  WHERE m.household = (SELECT household FROM household_members WHERE account = ?1)`

// What the others who share it have played. Only for someone who shares theirs.
export async function stylus(db: DB, me: string): Promise<HouseholdStylus> {
  const { results } = await db
    .prepare(
      `SELECT s.account, a.name, s.days, s.fitted, s.lifespan, s.details FROM household_stylus s JOIN accounts a ON a.id = s.account
       WHERE s.account IN (${SHARERS}) ORDER BY a.name`,
    )
    .bind(me)
    .all<{ account: string; name: string; days: string; fitted: number | null; lifespan: number; details: string }>()
  const mine = results.find((r) => r.account === me)
  if (!mine) throw new SyncError(404, 'Not sharing a stylus')
  return {
    fitted: mine.fitted,
    lifespan: mine.lifespan,
    details: JSON.parse(mine.details) as StylusDetails,
    people: results.filter((r) => r !== mine).map((r) => ({ username: r.name, days: JSON.parse(r.days) as StylusDays })),
  }
}

const whole = (n: unknown, max: number) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= max

function parseDays(x: unknown): StylusDays {
  const days = Object.entries((x ?? {}) as StylusDays)
  const ok = ([day, v]: [string, unknown]) =>
    /^\d{4}-\d\d-\d\d$/.test(day) && Array.isArray(v) && v.length === 2 && whole(v[0], 1e7) && whole(v[1], 1e5)
  if (typeof x !== 'object' || days.length > MAX_DAYS || !days.every(ok)) throw new SyncError(400, 'Bad days')
  return Object.fromEntries(days)
}

const MAX_PAST = 100

function parseInfo({ name, price, currency }: Record<string, unknown>): StylusInfo {
  const ok =
    (name === undefined || (typeof name === 'string' && name.length <= 60)) &&
    (price === undefined || (typeof price === 'number' && price > 0 && price < 1e9)) &&
    (currency === undefined || (typeof currency === 'string' && /^[A-Z]{3}$/.test(currency)))
  if (!ok) throw new SyncError(400, 'Bad stylus')
  return { name, price, currency } as StylusInfo
}

function parseStylusDetails(x: unknown): StylusDetails {
  if (typeof x !== 'object' || !x) throw new SyncError(400, 'Bad stylus')
  const { past, ...now } = x as Record<string, unknown>
  if (past === undefined) return parseInfo(now)
  if (!Array.isArray(past) || past.length > MAX_PAST) throw new SyncError(400, 'Bad stylus')
  return {
    ...parseInfo(now),
    past: past.map((p: Record<string, unknown> | null) => {
      const { since, until } = p ?? {}
      if (!whole(until, 1e14) || (since !== undefined && !whole(since, until as number))) throw new SyncError(400, 'Bad stylus')
      return { ...parseInfo(p!), since: since as number | undefined, until: until as number }
    }),
  }
}

// details is left out by a version of the app from before they were shared
function parseStylus(x: unknown): StylusSet {
  const { fitted = null, lifespan, details } = (x ?? {}) as Partial<StylusSet>
  if ((fitted !== null && !whole(fitted, 1e14)) || !whole(lifespan, 1e6) || !lifespan) throw new SyncError(400, 'Bad stylus')
  return { fitted, lifespan, details: details === undefined ? undefined : parseStylusDetails(details) }
}

// on: starts or stops sharing. Someone starting takes on the stylus the others already share, and theirs
// is used when nobody does. days: what they've played, which only changes a stylus still shared, so
// another device can't turn it back on. settings alone: a new stylus or a change to it, for everyone.
export async function saveStylus(db: DB, me: string, input: { on?: unknown; days?: unknown; settings?: unknown }, now = Date.now()) {
  if (input.on === false) {
    await db.prepare('DELETE FROM household_stylus WHERE account = ?1').bind(me).run()
    return
  }
  const later = 'MAX(household_stylus.updated_at + 1, ?2)' // it has to change for the others to notice
  if (input.days === undefined) {
    const { fitted, lifespan, details } = parseStylus(input.settings)
    const r = await db
      .prepare(
        `UPDATE household_stylus SET fitted = ?3, lifespan = ?4, details = COALESCE(?5, details), updated_at = ${later}
         WHERE account IN (${SHARERS}) AND EXISTS (SELECT 1 FROM household_stylus WHERE account = ?1)`,
      )
      .bind(me, now, fitted, lifespan, details ? JSON.stringify(details) : null)
      .run()
    if (!r.meta.changes) throw new SyncError(404, 'Not sharing a stylus')
    return
  }
  const days = JSON.stringify(parseDays(input.days))
  if (input.on !== true) {
    await db.prepare(`UPDATE household_stylus SET days = ?3, updated_at = ${later} WHERE account = ?1`).bind(me, now, days).run()
    return
  }
  const theirs = await db
    .prepare(`SELECT fitted, lifespan, details FROM household_stylus WHERE account IN (${SHARERS}) LIMIT 1`)
    .bind(me)
    .first<{ fitted: number | null; lifespan: number; details: string }>()
  const own = theirs ? undefined : parseStylus(input.settings)
  const { fitted, lifespan } = theirs ?? own!
  const details = theirs?.details ?? JSON.stringify(own?.details ?? {})
  const r = await db
    .prepare(
      `INSERT INTO household_stylus (account, days, fitted, lifespan, details, updated_at)
       SELECT ?1, ?3, ?4, ?5, ?6, ?2 WHERE EXISTS (SELECT 1 FROM household_members m JOIN household_members y
         ON y.household = m.household AND y.account <> m.account WHERE m.account = ?1)
       ON CONFLICT (account) DO UPDATE SET days = excluded.days, updated_at = ${later}`,
    )
    .bind(me, now, days, fitted, lifespan, details)
    .run()
  if (!r.meta.changes) throw new SyncError(409, 'Nobody to share with')
}
