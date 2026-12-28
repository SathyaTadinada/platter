import { useCallback, useEffect, useMemo, useRef } from 'react'
import { getFields, getProfile } from '../api/discogs/endpoints'
import type { DiscogsClient } from '../api/discogs/client'
import { onTableChange } from '../db/changes'
import { getSetting } from '../db/db'
import type { CloudApi } from '../lib/cloudApi'
import { useDiscogsProfileVersion } from './discogsProfile'
import { matchFields, type FieldMap } from '../lib/fields'
import type { CopyChoice } from '../lib/profile'

// What sending a profile and sending a household's records have in common: when to send, and the bits
// that come from Discogs.

// Discogs extras (the picture, field names) aren't worth holding anything up for
export const DISCOGS_WAIT = 4000
// They rarely change, so they're asked for again only after an hour (a minute after one fails)
const EXTRAS_FOR = 60 * 60_000

// A change to a collection goes up SOON after. Album years and record lengths fill in by themselves, a
// few a minute for hours on a big collection, so they go up at most LATER.
export const SOON = 3000
export const LATER = 60_000

// what p gives, or undefined if it fails or takes longer than ms
const within = <T>(ms: number, p: Promise<T>) => Promise.race([p.catch(() => undefined), new Promise<undefined>((r) => setTimeout(r, ms))])

// Asks for something from Discogs at most once an hour (or a minute after a failure), never twice at
// once, and gives the last good answer while it can't get a new one
function extra<T>(get: () => Promise<T>) {
  let value: T | undefined
  let at = 0
  let ok = false
  let asking: Promise<void> | null = null
  return async () => {
    if (!asking && Date.now() - at >= (ok ? EXTRAS_FOR : LATER)) {
      at = Date.now()
      asking = get()
        .then(
          (v) => void ((value = v), (ok = true)),
          () => void (ok = false),
        )
        .finally(() => (asking = null))
    }
    if (asking) await within(DISCOGS_WAIT, asking)
    return value
  }
}

// The Discogs picture, and the names and roles of the fields whose values go with each record
export function useDiscogsExtras(client: DiscogsClient | null, username: string | null) {
  const version = useDiscogsProfileVersion()
  const picture = useMemo(
    () => (client && username ? extra(() => getProfile(client, username).then((p) => p.avatar_url)) : null),
    [client, username, version],
  )
  const fieldList = useMemo(
    () => (client && username ? extra(() => getFields(client, username).then((r) => r.fields)) : null),
    [client, username],
  )
  // null when the fields can't be had right now
  const copyChoice = useCallback(
    async (details: string[]): Promise<CopyChoice | null | undefined> => {
      if (!details.length) return undefined
      if (details.every((d) => d === 'rating')) return { details, fields: [] }
      const fields = await fieldList?.()
      if (!fields) return null
      // what each field is for, as Collection fields matched them, so others can match it to theirs
      const matches = matchFields(fields, (await getSetting<FieldMap>('fieldMap')) ?? {})
      const roles = new Map(matches.map((m) => [m.field?.id, m.spec.key]))
      return {
        details,
        fields: [...fields].sort((a, b) => a.position - b.position).map((f) => ({ id: f.id, name: f.name, role: roles.get(f.id) })),
      }
    },
    [fieldList],
  )
  return { picture, copyChoice }
}

// Runs a pass a little after the tables it's built from change. One at a time: two switches flipped in a
// row shouldn't send everything twice at once, and a pass covers everything changed before it starts. One
// that fails, or gives false for something it couldn't send yet, is tried again in a minute.
export function usePasses(
  api: CloudApi | null,
  pass: () => Promise<boolean>,
  soon: ReadonlySet<string>,
  background: ReadonlySet<string>, // what fills in by itself
) {
  const running = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const due = useRef(Infinity)
  const later = useRef<(wait: number) => void>(() => {})
  const now = useCallback(() => {
    clearTimeout(timer.current)
    due.current = Infinity
    const next = running.current.then(pass).then((done) => void (done || later.current(LATER)))
    running.current = next.catch(() => later.current(LATER))
    return next
  }, [pass])
  later.current = (wait: number) => {
    const at = Date.now() + wait
    if (at >= due.current) return
    due.current = at
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void now().catch(() => {}), wait)
  }
  useEffect(() => {
    if (!api) return
    const stop = onTableChange((table) => {
      if (soon.has(table)) later.current(SOON)
      else if (background.has(table)) later.current(LATER)
    })
    return () => {
      stop()
      clearTimeout(timer.current)
      due.current = Infinity
    }
  }, [api, soon, background])
  // the picture may be a new one
  const version = useDiscogsProfileVersion()
  useEffect(() => {
    if (version) later.current(SOON)
  }, [version])
  const within = useCallback((wait: number) => later.current(wait), [])
  return { now, within }
}
