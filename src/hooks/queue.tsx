import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  addToFolder,
  getFields,
  getOwnedInstances,
  getProfile,
  rateInstance,
  removeWant,
  searchReleases,
  setFieldValue,
} from '../api/discogs/endpoints'
import type { DiscogsClient } from '../api/discogs/client'
import { searchMbBarcode } from '../api/musicbrainz'
import { holdBackground } from '../lib/task'
import { toast } from '../components/Toaster'
import { db, getSetting, setSetting } from '../db/db'
import { lookupBarcode } from '../lib/lookup'
import { oneTabAtATime } from '../lib/lock'
import { matchFields, type FieldMap } from '../lib/fields'
import type { Metadata } from '../lib/metadata'
import { addedWithoutEntry, addReady, applyBatchDetails, lookupPending, resetInterrupted, type AddDeps } from '../lib/queue'
import { refreshReleases } from '../lib/sync'
import { useCloud } from './cloud'
import { useSession, useStillSignedIn } from './session'
import { useSync } from './sync'
import { plural } from '../lib/format'
import { sendUnsent } from '../lib/unsent'

type Run = { kind: 'lookup' | 'add'; done: number; total: number; left?: number } | null
// at: when it started, before anything that cut it short
type AddJob = { folderId: number; removeFromWantlist: boolean; at?: number }

type Ctx = {
  run: Run
  online: boolean
  kick: () => void // look up anything pending
  startAdding: (job: AddJob) => Promise<void>
}

const QueueContext = createContext<Ctx | null>(null)
const LOCK = 'platter-batch' // one tab adds at a time, or each would add every record
const JOB_KEY = 'batchAddJob' // remembered so adding resumes after a reload
export const SHARED_KEY = 'batchShared' // store, date, and location for the whole batch

const useOnline = () => {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

// How the batch gets records onto Discogs
const addingWith = (client: DiscogsClient, username: string): AddDeps => ({
  addToFolder: async (folderId, releaseId) => (await addToFolder(client, username, folderId, releaseId)).instance_id,
  setField: (t, fieldId, value) => setFieldValue(client, username, t, fieldId, value),
  setRating: (t, rating) => rateInstance(client, username, t, rating),
  removeWant: (releaseId) => removeWant(client, username, releaseId),
  ownedInstances: async (releaseId) => (await getOwnedInstances(client, username, releaseId)).releases,
})

// Works through the batch in the background: looks up scans as soon as there's
// a connection, and finishes an add-to-collection run even across reloads.
export function QueueProvider({ children }: { children: ReactNode }) {
  const { client, session } = useSession()
  const { sync } = useSync()
  // read when a run starts: it's a new function on every render, and a run mustn't start over for that
  const { claim } = useCloud()
  const claimNow = useRef(claim)
  claimNow.current = claim
  const online = useOnline()
  const [run, setRun] = useState<Run>(null)
  const busy = useRef(false)
  // scans that came in, or lookups put off, while something else was running: looked up once it's done
  const more = useRef(false)
  // Adding goes ahead of looking up: the lookups under way stop after the one they're on
  const looking = useRef<Promise<void>>(undefined)
  const adding = useRef(false)
  const lookupsNow = useRef(() => Promise.resolve())
  const catchUp = () => {
    if (!more.current || adding.current) return
    more.current = false
    void lookupsNow.current()
  }
  const isSignedIn = useStillSignedIn()

  const lookups = useCallback(async () => {
    if (busy.current || adding.current) {
      more.current = true
      return looking.current
    }
    if (!client || !navigator.onLine) return
    busy.current = true
    let done = () => {}
    looking.current = new Promise((r) => (done = r))
    const release = holdBackground()
    try {
      const search = (p: Parameters<typeof searchReleases>[1]) => searchReleases(client, p).then((r) => r.results)
      const end = await lookupPending((b) => lookupBarcode(b, { searchDiscogs: search, searchMb: (x) => searchMbBarcode(x) }), {
        onProgress: (done, total) => setRun(total ? { kind: 'lookup', done, total } : null),
        shouldStop: () => adding.current,
      })
      if (end === 'stopped') more.current = true
    } finally {
      release()
      busy.current = false
      setRun(null)
      done()
      catchUp()
    }
  }, [client])
  lookupsNow.current = lookups

  const adds = useCallback(
    async (job: AddJob) => {
      if (!client || !session || adding.current) return
      adding.current = true
      await looking.current
      busy.current = true
      const release = holdBackground()
      // edits still on their way go first, or they'd land on top of what this fills in
      await sendUnsent()
      const still = () => isSignedIn(session.username)
      try {
        const wants = new Set((await db.wants.toArray()).map((w) => w.releaseId))
        const r = await addReady(addingWith(client, session.username), {
          ...job,
          wants,
          claim: claimNow.current,
          shouldStop: () => !still(),
          onProgress: (done, total, left) => setRun({ kind: 'add', done, total, left }),
        })
        if (r.end === 'stopped') return // signed out
        if (r.end === 'offline') {
          // only a lost connection is noticed coming back, so only then does it carry on by itself
          toast(navigator.onLine ? `${r.reason} The rest are still in Batch.` : 'You’re offline. Adding resumes when you’re back online.', {
            tone: 'error',
          })
          return // keep the job so it resumes
        }
        await setSetting(JOB_KEY, null)
        if (r.failed) toast(`Added ${plural(r.added, 'record')}. ${r.failed} didn’t go through. Check the batch.`, { tone: 'error' })
        else if (r.added) toast(`Added ${plural(r.added, 'record')} to your collection`, { tone: 'success' })
        const missing = [...new Set([...r.missing, ...(job.at ? await addedWithoutEntry(job.at) : [])])]
        if (missing.length) {
          // just those records when that's quicker, else the whole collection
          const done = await refreshReleases(client, session.username, missing, still).catch(() => false)
          if (!done) sync(true)
        }
      } finally {
        release()
        busy.current = false
        adding.current = false
        setRun(null)
        catchUp()
      }
    },
    [client, session, sync],
  )

  const startAdding = useCallback(
    async (asked: AddJob) => {
      // the last run's start, if something cut it short
      const job = { ...asked, at: (await getSetting<AddJob | null>(JOB_KEY))?.at ?? Date.now() }
      if (client && session) {
        // work out each record's field values from the shared and per-record details
        const [{ fields }, profile, map, shared] = await Promise.all([
          getFields(client, session.username),
          getProfile(client, session.username).catch(() => null),
          getSetting<FieldMap>('fieldMap'),
          getSetting<Metadata>(SHARED_KEY),
        ])
        await applyBatchDetails(shared ?? {}, matchFields(fields, map ?? {}), profile?.curr_abbr ?? 'USD')
      }
      await setSetting(JOB_KEY, job)
      await oneTabAtATime(LOCK, async () => {
        await setSetting(JOB_KEY, job) // the tab before this one cleared it when it finished
        await adds(job)
      })
    },
    [adds, client, session],
  )

  // on start: tidy up anything a reload interrupted, then carry on
  useEffect(() => {
    if (!client || !online) return
    let gone = false
    ;(async () => {
      // what another tab is adding isn't interrupted, so this waits for it
      await oneTabAtATime(LOCK, async () => {
        if (gone) return
        await resetInterrupted()
        const job = await getSetting<AddJob | null>(JOB_KEY)
        if (job) await adds(job)
      })
      if (!gone) await lookups()
    })()
    return () => {
      gone = true
    }
  }, [client, online, adds, lookups])

  return <QueueContext.Provider value={{ run, online, kick: lookups, startAdding }}>{children}</QueueContext.Provider>
}

export function useQueue() {
  const ctx = useContext(QueueContext)
  if (!ctx) throw new Error('useQueue outside QueueProvider')
  return ctx
}
