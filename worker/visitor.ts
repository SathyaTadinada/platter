// People without an account who still leave something behind: a gift they've reserved, or a record
// they've asked to hear. Each goes by a random
// token their browser made and keeps. Only a fingerprint of it is stored, and a different one for each place
// it's used, so nothing here says that two of them are the same person.

import { sha256 } from './crypto'
import { SyncError, type DB } from './shared'

export async function visitorIn(place: string, token: unknown): Promise<string> {
  if (typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) throw new SyncError(400, 'Bad visitor')
  return sha256(`${place}:${token}`)
}

// Nothing counts once its time is up, whether or not this has run. It goes along with something every open
// app asks for, since nothing here runs by itself.
export async function clearExpired(db: DB, now = Date.now()) {
  await db.batch([
    db.prepare('DELETE FROM gifts WHERE expires_at <= ?1').bind(now),
    db.prepare('DELETE FROM guest_sessions WHERE expires_at <= ?1').bind(now),
  ])
}
