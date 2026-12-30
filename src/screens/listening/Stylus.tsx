import { useEffect, useState } from 'react'
import { Row } from '../../components/CopyDetails'
import { PriceInput } from '../../components/PriceInput'
import { DateInput } from '../../components/DateInput'
import { formatDay, localDate } from '../../lib/time'
import { Sheet } from '../../components/Sheet'
import { toast } from '../../components/Toaster'
import { Button, inline, List, Section, cardClass } from '../../components/ui'
import { db } from '../../db/db'
import { useKept } from '../../db/kept'
import { checkPrices, useCurrency, usePriceCheck } from '../../hooks/prices'
import { useHousehold } from '../../hooks/household'
import { useSignedIn } from '../../hooks/session'
import { whyNot } from '../../lib/cloudApi'
import { sharedStylus } from '../../lib/household'
import {
  daysUse,
  fitNew,
  perHour,
  saveStylusSettings,
  staleLengths,
  stylusSettings,
  stylusUse,
  type PastStylus,
  type StylusSettings,
} from '../../lib/stylus'
import { formatMoney } from '../../lib/value'
import { hoursText as hours, plural } from '../../lib/format'

const dayStart = (iso: string) => new Date(`${iso}T00:00`).getTime()

// Hours on the stylus, in the Listening view. The section (heading and all) waits for the
// numbers, so the heading doesn't show alone. A stylus shared with your household has everyone's hours on it.
export function Stylus() {
  const { client, session } = useSignedIn()
  const currency = useCurrency()
  const check = usePriceCheck()
  const { change } = useHousehold()
  const [editing, setEditing] = useState<'now' | number | null>(null) // or which past one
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
      // a shared one is only its date and lifespan; the rest is about your own
      const settings: StylusSettings = shared ? { since: shared.fitted ?? undefined, lifespan: shared.lifespan } : yours
      // yours come from the log here, so one just logged is in already
      const known = new Map(lengths.map((l) => [l.releaseId, l]))
      const you = stylusUse(plays, known, settings.since)
      const people = shared?.people.map((p) => ({ name: p.username, ...daysUse(p.days, settings.since) })) ?? []
      const use = people.reduce((sum, p) => ({ ...sum, hours: sum.hours + p.hours, plays: sum.plays + p.plays }), you)
      return {
        settings,
        shared: Boolean(shared),
        use,
        past: (settings.past ?? []).map((p) => ({ ...p, hours: stylusUse(plays, known, p.since, p.until).hours })),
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
  const { settings, use, people, past } = data
  const share = Math.min(1, use.hours / settings.lifespan)
  const over = use.hours >= settings.lifespan
  const rate = (price: number | undefined, h: number) => {
    const n = perHour(price, h)
    return n && currency ? `${formatMoney(n, currency)} an hour` : undefined
  }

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

  async function changePast(change: (list: PastStylus[]) => PastStylus[]) {
    if (await save({ ...settings, past: change(settings.past ?? []) })) setEditing(null)
  }

  async function fitted() {
    const before = settings
    const today = dayStart(localDate(Date.now()))
    if (await save(data?.shared ? { ...settings, since: today } : fitNew(settings, today)))
      toast('Counting from today', { action: { label: 'Undo', onClick: () => void save(before) } })
  }

  return (
    <Section title="Stylus">
      <div className={`${cardClass} p-4`}>
        {settings.name && <p className="mb-1 truncate text-sm font-medium">{settings.name}</p>}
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
          <p className="tabular-nums">{[plural(use.plays, 'play'), rate(settings.price, use.hours)].filter(Boolean).join(' · ')}</p>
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
        {past.length > 0 && (
          <ul className="mt-3 border-t border-stone-200 pt-2 text-sm dark:border-stone-800" aria-label="Past styli">
            {past.map((p, i) => (
              <li key={p.until}>
                <button
                  type="button"
                  onClick={() => setEditing(i)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50 dark:hover:bg-stone-800/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{p.name || 'Past stylus'}</span>
                    <span className="block truncate text-xs text-stone-500">
                      {p.since ? `${formatDay(localDate(p.since))} to ` : 'Until '}
                      {formatDay(localDate(p.until))}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-stone-500 tabular-nums">
                    <span className="block">{hours(p.hours)} hours</span>
                    {rate(p.price, p.hours) && <span className="block text-xs">{rate(p.price, p.hours)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={fitted}>
            New stylus
          </Button>
          <Button variant="secondary" onClick={() => setEditing('now')}>
            Edit
          </Button>
        </div>
        {editing === 'now' && (
          <StylusSheet
            stylus={settings}
            lifespan={settings.lifespan}
            shared={data.shared}
            onSave={async (s, lifespan) => {
              if (await save({ ...settings, ...s, lifespan })) setEditing(null)
            }}
            onClose={() => setEditing(null)}
          />
        )}
        {typeof editing === 'number' && settings.past?.[editing] && (
          <StylusSheet
            stylus={settings.past[editing]}
            onSave={(s) => changePast((list) => list.map((p, i) => (i === editing ? { ...p, ...s } : p)))}
            onRemove={() => changePast((list) => list.filter((_, i) => i !== editing))}
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </Section>
  )
}

type Edited = Pick<PastStylus, 'since' | 'name' | 'price'> & { until?: number }

// The one that's on, or (with onRemove) a past one
function StylusSheet({
  stylus,
  lifespan: before,
  shared,
  onSave,
  onRemove,
  onClose,
}: {
  stylus: Edited
  lifespan?: number
  shared?: boolean
  onSave: (s: Edited, lifespan: number) => void
  onRemove?: () => void
  onClose: () => void
}) {
  const day = (t?: number) => (t ? localDate(t) : '')
  const [since, setSince] = useState(day(stylus.since))
  const [until, setUntil] = useState(day(stylus.until))
  const [name, setName] = useState(stylus.name ?? '')
  const [price, setPrice] = useState(stylus.price ? String(stylus.price) : '')
  const [lifespan, setLifespan] = useState(String(before ?? ''))
  const hoursSet = Number(lifespan)
  const valid = onRemove ? Boolean(until) && (!since || since <= until) : Number.isInteger(hoursSet) && hoursSet > 0
  const edited: Edited = {
    since: since ? dayStart(since) : undefined,
    ...(!shared && { name: name.trim() || undefined, price: Number(price) || undefined }),
    ...(onRemove && until && { until: dayStart(until) }),
  }
  return (
    <Sheet
      title={onRemove ? 'Past stylus' : 'Stylus'}
      onClose={onClose}
      width="md"
      bodyClassName="p-4"
      footer={
        <div className="grid grid-cols-2 gap-2">
          {onRemove ? (
            <Button variant="destructive" onClick={onRemove}>
              Remove
            </Button>
          ) : (
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          )}
          <Button disabled={!valid} onClick={() => onSave(edited, hoursSet)}>
            Save
          </Button>
        </div>
      }
    >
      <List>
        {!shared && (
          <Row label="Model">
            <input
              aria-label="Model"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="off"
              placeholder="Add"
              className={inline}
            />
          </Row>
        )}
        <Row label="Fitted on">
          <DateInput value={since} onChange={setSince} label="Fitted on" placeholder="Not set" />
        </Row>
        {onRemove ? (
          <Row label="Replaced on">
            <DateInput value={until} onChange={setUntil} label="Replaced on" placeholder="Not set" />
          </Row>
        ) : (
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
        )}
        {!shared && (
          <Row label="Price">
            <PriceInput aria-label="Price" value={price} onChange={setPrice} />
          </Row>
        )}
      </List>
    </Sheet>
  )
}
