import type { Asked, GuestRecord, GuestState } from '../../worker/guests'
import { CloudError, type GuestReader } from '../lib/cloudApi'
import { forGuests } from '../lib/guests'
import { toLibraryItem } from '../lib/items'
import { currentDemoCollection } from './backend'

// Record Requests in the demo, with nothing sent: a couple of made-up guests ask for something, and the link opens
// the sample collection on any device, where what's asked for stays.
export const DEMO_CODE = 'demo'
const HOURS = 4 * 60 * 60_000
const ASKS_AFTER = [6_000, 30_000]

let opened: { at: number; until: number } | null = null
let sent: GuestRecord[] = []
let asked: Asked[] = []
let madeUp = 0

// whatever the made-up guests have got round to by now
function turnUp() {
  if (!opened) return
  while (madeUp < ASKS_AFTER.length && Date.now() - opened.at > ASKS_AFTER[madeUp]) {
    madeUp++
    const free = sent.filter((r) => !asked.some((a) => a.record === r.id))
    const pick = free[(madeUp * 7) % free.length]
    if (pick) asked = [...asked, { record: pick.id, state: 'waiting', mine: false }]
  }
}

export function start() {
  opened = { at: Date.now(), until: Date.now() + HOURS }
  sent = []
  asked = []
  madeUp = 0
  return { code: DEMO_CODE, until: opened.until }
}
export const addRecords = (records: GuestRecord[]) => void (sent = [...sent, ...records])
export function requests() {
  if (!opened) throw new CloudError(404, 'No session')
  turnUp()
  return { until: opened.until, waiting: asked.filter((a) => a.state === 'waiting').map((a) => a.record) }
}
export const answer = (record: number, state: 'played' | 'dismissed') =>
  void (asked = asked.map((a) => (a.record === record ? { ...a, state } : a)))
export const end = () => void (opened = null)

const later = Date.now() + HOURS // when it's only the link that's been opened
const now = (): GuestState => ({ until: opened?.until ?? later, asked })
export const demoGuest: GuestReader = {
  guestRecords: async () => {
    const records = sent.length ? sent : forGuests((await currentDemoCollection()).items.map(toLibraryItem))
    return { ...now(), records, more: false }
  },
  guestState: async () => now(),
  askGuest: async (_code, record) => {
    if (!asked.some((a) => a.record === record)) asked = [...asked, { record, state: 'waiting', mine: true }]
    return now()
  },
  unaskGuest: async (_code, record) => {
    asked = asked.filter((a) => a.record !== record)
    return now()
  },
}
