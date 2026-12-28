import { useEffect, useState } from 'react'
import { Row } from '../../components/CopyDetails'
import { DateInput } from '../../components/DateInput'
import { formatDay, localDate } from '../../lib/time'
import { Sheet } from '../../components/Sheet'
import { statCard } from '../../components/stats'
import { toast } from '../../components/Toaster'
import { Button, inline, List, Section } from '../../components/ui'
import { db } from '../../db/db'
import { useKept } from '../../db/kept'
import { checkPrices, useCurrency, usePriceCheck } from '../../hooks/prices'
import { useHousehold } from '../../hooks/household'
import { useSignedIn } from '../../hooks/session'
import { whyNot } from '../../lib/cloudApi'
import { sharedStylus } from '../../lib/household'
import { daysUse, saveStylusSettings, staleLengths, stylusSettings, stylusUse, type StylusSettings } from '../../lib/stylus'
import { hoursText as hours, plural } from '../../lib/format'

const dayStart = (iso: string) => new Date(`${iso}T00:00`).getTime()

// Hours on the stylus, in the Listening view. The section (heading and all) waits for the
// numbers, so the heading doesn't show alone. A stylus shared with your household has everyone's hours on it.
export function Stylus() {
  const { client, session } = useSignedIn()
  const currency = useCurrency()
  const check = usePriceCheck()
  const { change } = useHousehold()
  const [editing, setEditing] = useState(false)
  const data = useKept(
    'stylus',
    async () => {
      const [yours, shared, plays, lengths, missing] = await Promise.all([
        stylusSettings(),
        sharedStylus(),
        db.plays.toArray(),
        db.lengths.toArray(),
        staleLengths(),
      ])
      const settings = shared ? { since: shared.fitted ?? undefined, lifespan: shared.lifespan } : yours
      // yours come from the log here, so one just logged is in already
      const you = stylusUse(plays, new Map(lengths.map((l) => [l.releaseId, l])), settings.since)
      const people = shared?.people.map((p) => ({ name: p.username, ...daysUse(p.days, settings.since) })) ?? []
      const use = people.reduce((sum, p) => ({ ...sum, hours: sum.hours + p.hours, plays: sum.plays + p.plays }), you)
      return {
        settings,
        shared: Boolean(shared),
        use,
        people: people.length ? [{ name: 'You', ...you }, ...people] : [],
        missing: missing.length,
      }
    },
    [],
  )

  // records played since the last check have no length yet
  const missing = data?.missing ?? 0
  useEffect(() => {
    if (!missing || !currency || check.running || check.error || session.expired) return
    const t = setTimeout(() => checkPrices(client, [], currency), 1000)
    return () => clearTimeout(t)
  }, [missing, currency, client, check.running, check.error, session.expired])

  if (!data) return null
  const { settings, use, people } = data
  const share = Math.min(1, use.hours / settings.lifespan)
  const over = use.hours >= settings.lifespan

  // whether it was saved. A shared one is changed for everyone.
  async function save(s: StylusSettings) {
    if (!data?.shared) await saveStylusSettings(s)
    else {
      try {
        await change((api) => api.saveStylus({ settings: { fitted: s.since ?? null, lifespan: s.lifespan } }))
      } catch (e) {
        toast(whyNot(e), { tone: 'error' })
        return false
      }
    }
    return true
  }

  async function fitted() {
    const before = settings
    if (await save({ ...settings, since: dayStart(localDate(Date.now())) }))
      toast('Counting from today', { action: { label: 'Undo', onClick: () => void save(before) } })
  }

  return (
    <Section title="Stylus">
      <div className={`${statCard} p-4`}>
        <div className="flex items-baseline justify-between gap-3">
          <p>
            <span className="text-2xl font-bold tabular-nums">{hours(use.hours)}</span>{' '}
            <span className="text-sm text-stone-500">hours</span>
          </p>
          <p className="text-right text-sm text-stone-500">
            {!settings.since
              ? `since ${data.shared ? 'the' : 'your'} first logged play`
              : localDate(settings.since) === localDate(Date.now())
                ? 'since today'
                : `since ${formatDay(localDate(settings.since))}`}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label="Stylus wear"
          aria-valuemin={0}
          aria-valuemax={settings.lifespan}
          aria-valuenow={Math.round(use.hours)}
          className="mt-3 h-2 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800"
        >
          <div
            className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-accent'}`}
            style={{ width: `${Math.max(share * 100, use.hours ? 1 : 0)}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-sm text-stone-500">
          <p className={over ? 'font-medium text-red-600 dark:text-red-400' : ''}>
            {over
              ? `Past ${settings.lifespan.toLocaleString()} hours`
              : `${Math.round(settings.lifespan - use.hours).toLocaleString()} of ${settings.lifespan.toLocaleString()} hours left`}
          </p>
          <p className="tabular-nums">{plural(use.plays, 'play')}</p>
        </div>
        {people.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-stone-200 pt-3 text-sm dark:border-stone-800">
            {people.map((p) => (
              <li key={p.name} className="flex justify-between gap-3">
                <span className="truncate">{p.name}</span>
                <span className="shrink-0 text-stone-500 tabular-nums">{hours(p.hours)} hours</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={fitted}>
            New stylus
          </Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>
        {editing && (
          <StylusSheet
            settings={settings}
            onSave={async (s) => {
              if (await save(s)) setEditing(false)
            }}
            onClose={() => setEditing(false)}
          />
        )}
      </div>
    </Section>
  )
}

function StylusSheet({
  settings,
  onSave,
  onClose,
}: {
  settings: StylusSettings
  onSave: (s: StylusSettings) => void
  onClose: () => void
}) {
  const [since, setSince] = useState(settings.since ? localDate(settings.since) : '')
  const [lifespan, setLifespan] = useState(String(settings.lifespan))
  const hoursSet = Number(lifespan)
  const valid = Number.isInteger(hoursSet) && hoursSet > 0
  return (
    <Sheet
      title="Stylus"
      onClose={onClose}
      width="md"
      bodyClassName="p-4"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid} onClick={() => onSave({ since: since ? dayStart(since) : undefined, lifespan: hoursSet })}>
            Save
          </Button>
        </div>
      }
    >
      <List>
        <Row label="Fitted on">
          <DateInput value={since} onChange={setSince} label="Fitted on" placeholder="Not set" />
        </Row>
        <Row label="Replace after">
          <label className="flex items-center justify-end gap-1">
            <input
              aria-label="Replace after, in hours"
              value={lifespan}
              onChange={(e) => setLifespan(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              className={inline}
            />
            <span className="shrink-0 pr-2 font-medium text-stone-500">hours</span>
          </label>
        </Row>
      </List>
    </Sheet>
  )
}
