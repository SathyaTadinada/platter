import Dexie, { type EntityTable, type Table } from 'dexie'
import { captureMiddleware, newUid, type Kind } from './capture'
import { changesMiddleware } from './changes'
import type { SearchResult } from '../api/discogs/types'
import type { Contents } from '../lib/contents'
import type { Metadata } from '../lib/metadata'
import type { Play } from '../lib/plays'
import type { CopyDetails } from '../lib/profile'
import type { RecordLength } from '../lib/stylus'
import type { PriceEntry, ValueSnapshot } from '../lib/value'

export type Session = {
  id: 'current'
  kind: 'token' | 'oauth' | 'demo'
  token: string
  secret?: string // OAuth token secret
  username: string
  userId: number
  expired?: boolean // Discogs stopped accepting it; signing in again picks up where it left off
}

export type CacheEntry = { key: string; data: unknown; fetchedAt: number }

// Enough to check ownership
export type OwnedItem = { instanceId: number; releaseId: number; masterId: number; folderId: number }

// One copy in the user's collection, as shown in the library
export type LibraryItem = OwnedItem & {
  title: string
  artist: string
  year: number
  thumb?: string
  cover?: string
  label?: string
  catno?: string
  format: string // display text, e.g. "2× Vinyl, LP, Album"
  formatNames: string[] // Vinyl, CD, Cassette…
  formatTags: string[] // LP, 7", Album, Reissue…
  genres: string[]
  styles: string[]
  dateAdded: string
  rating: number
  fields: Record<number, string> // custom field id -> value
  originalCover?: string // set when the user picked a different cover
  originalThumb?: string
  originalYear?: number // when the album first came out, from its master; merged in when read (see masters.ts)
  originalDate?: string // the same, to the month or day when known
  owner?: string // whose it is, for a housemate's record. Never set on your own.
}
// A record someone in your household shares, with the details of their copy they chose to show
export type HousemateItem = Omit<LibraryItem, 'folderId' | 'rating' | 'fields'> & { owner: string; copy?: CopyDetails }
export type WantItem = {
  releaseId: number
  masterId: number
  // enough to list it; missing on wants synced before the wantlist page existed
  title?: string
  artist?: string
  thumb?: string
  cover?: string // missing on wants synced before profiles showed covers
  year?: number
  format?: string
  dateAdded?: string
}
export type Setting = { key: string; value: unknown }

// A change not sent to the server yet. Only what changed and when: the current value is read when it's sent.
export type OutboxEntry = { kind: Kind; key: string; at: number }

// A cover the user picked from the release's other Discogs images
export type CoverChoice = { instanceId: number; cover: string; thumb: string }

// Short description of a release, enough to show it in the batch list
export type ReleaseSummary = {
  id: number
  masterId?: number
  title: string
  artist: string
  thumb?: string
  label?: string
  catno?: string
  year?: string
  format?: string
}

type QueueStatus =
  | 'pending' // waiting to be looked up
  | 'looking'
  | 'ready' // one release chosen, waiting to be added
  | 'choose' // several matches, the user picks
  | 'notfound'
  | 'adding'
  | 'added'
  | 'failed' // lookup or add went wrong; error says why

// One record in a batch: a scan, a typed barcode, or a release known up front ('csv'), from an import
// or picked from someone's profile
export type QueueItem = {
  id?: number
  createdAt: number
  source: 'scan' | 'typed' | 'csv'
  from?: string // the profile it was picked from, if it was
  status: QueueStatus
  barcode?: string
  candidates?: SearchResult[]
  via?: 'discogs' | 'musicbrainz'
  guess?: string // what MusicBrainz said the barcode was
  release?: ReleaseSummary
  raw?: SearchResult // the chosen search result, to add it to the library right away
  folderId?: number // set by CSV import; otherwise the batch folder is used
  rating?: number
  fields?: Record<number, string>
  meta?: Metadata // details typed in the batch for this record (scans only)
  dropped?: string[] // details that had nowhere to go
  error?: string
  addStartedAt?: number
  addingBy?: string // the device adding it, when cloud sync is on
  instanceId?: number
  fill?: boolean // fills in details on the copy at instanceId instead of adding one
  was?: { fields: Record<number, string>; rating?: number } // a fill's values it replaces, to show what changes
  warning?: string // added, but something minor went wrong (e.g. a field didn't save)
  uid?: string // the same record on every device
  seq?: number // where the server had it when this device last heard; claims check it hasn't moved
}

// The year an album first came out, from its Discogs master (0 when Discogs doesn't say), and the
// date ("1973-03-24" or "1973-03") from its main release when known
export type MasterYear = { masterId: number; year: number; date?: string; main?: number; at: number }

// A change Discogs doesn't have yet (see lib/unsent.ts). value is what it's going to be, and before is what
// Discogs had. rev changes with every edit, so one made while the last is on its way isn't lost.
type UnsentBase = { key: string; at: number; rev: string; tries: number; releaseId: number }
export type UnsentCopy = UnsentBase & {
  kind: 'copy'
  instanceId: number
  what: 'rating' | 'folder' | number // or a field's id
  value: string | number
  before: string | number
  plays?: string[] // uids of the plays that made this change
}
export type Unsent = UnsentCopy | (UnsentBase & { kind: 'want'; item: WantItem; value: boolean; before: boolean })

export class PlatterDB extends Dexie {
  session!: EntityTable<Session, 'id'>
  cache!: EntityTable<CacheEntry, 'key'>
  collection!: EntityTable<LibraryItem, 'instanceId'>
  wants!: EntityTable<WantItem, 'releaseId'>
  settings!: EntityTable<Setting, 'key'>
  queue!: EntityTable<QueueItem, 'id'>
  covers!: EntityTable<CoverChoice, 'instanceId'>
  prices!: EntityTable<PriceEntry, 'releaseId'>
  valueHistory!: EntityTable<ValueSnapshot, 'date'>
  plays!: EntityTable<Play, 'id'>
  masters!: EntityTable<MasterYear, 'masterId'>
  barcodes!: EntityTable<{ barcode: string; releaseIds: number[] }, 'barcode'>
  lengths!: EntityTable<RecordLength, 'releaseId'>
  outbox!: Table<OutboxEntry, [Kind, string]>
  housemates!: Table<HousemateItem, [string, number]>
  unsent!: EntityTable<Unsent, 'key'>
  contents!: EntityTable<Contents, 'releaseId'>

  constructor(name = 'platter') {
    super(name)
    this.version(1).stores({
      session: 'id',
      cache: 'key, fetchedAt',
      collection: 'instanceId, releaseId, masterId',
      wants: 'releaseId, masterId',
      settings: 'key',
    })
    // v2 keeps full details for the library; resync to fill them in
    this.version(2)
      .stores({ collection: 'instanceId, releaseId, masterId, folderId, dateAdded' })
      .upgrade(async (tx) => {
        await tx.table('collection').clear()
        await tx.table('settings').delete('collectionSyncedAt')
      })
    this.version(3).stores({ queue: '++id, status, createdAt' })
    this.version(4).stores({ covers: 'instanceId' })
    this.version(5).stores({ prices: 'releaseId, at', valueHistory: 'date' })
    this.version(6).stores({ plays: '++id, instanceId, at' })
    this.version(7).stores({ masters: 'masterId, at' })
    this.version(8).stores({ barcodes: 'barcode' })
    this.version(9).stores({ lengths: 'releaseId, at' })
    // cloud sync: plays and batch records get ids that hold across devices
    this.version(10)
      .stores({ plays: '++id, instanceId, at, uid', queue: '++id, status, createdAt, uid', outbox: '[kind+key], at' })
      .upgrade(async (tx) => {
        await tx
          .table('plays')
          .toCollection()
          .modify((p) => void (p.uid ??= newUid()))
        await tx
          .table('queue')
          .toCollection()
          .modify((q) => void (q.uid ??= newUid()))
      })
    // what the people in your household share
    this.version(11).stores({ housemates: '[owner+instanceId], owner, instanceId, releaseId, masterId' })
    // changes on their way to Discogs
    this.version(12).stores({ unsent: 'key, at' })
    // songs and credits, to search by
    this.version(13).stores({ contents: 'releaseId' })
    this.use(captureMiddleware)
    this.use(changesMiddleware)
  }
}

export const db = new PlatterDB()

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return (await db.settings.get(key))?.value as T | undefined
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value })
}
