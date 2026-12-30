import { Dices } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { DiscogsCredit } from '../components/ReleaseCardView'
import { ChartColumns, MonthBars, RecordList, Tile } from '../components/stats'
import { Button, buttonClass, Card, Notice, Section, Spinner } from '../components/ui'
import { useLibrary } from '../hooks/library'
import { useListening, usePlayFields } from '../hooks/plays'
import { useSignedIn } from '../hooks/session'
import { anniversaries } from '../lib/anniversaries'
import { discogsCollection, plural } from '../lib/format'
import { listeningStats } from '../lib/plays'
import { wholePlays } from '../lib/sides'
import { dayAgo, localDate } from '../lib/time'
import { byMonth } from '../lib/value'
import { PlayPicker } from './collection/PlayPicker'
import { Stylus } from './listening/Stylus'
import { listeningLayout, type ListeningKey } from '../lib/statsLayout'

const TOP = 8

// The Listening view of the Stats tab
export function ListeningStats() {
  const data = useListening()
  const { username } = useSignedIn()
  const ids = usePlayFields()
  const [picking, setPicking] = useState(false)
  const library = useLibrary() // with the albums' own dates
  if (!data) return <Spinner />

  const { rows, theirs } = data
  const plays = wholePlays(data.plays)
  const stats = listeningStats(rows)
  // what you've played of your housemates' records too
  const all = listeningStats([...rows, ...theirs])
  const months = byMonth(
    plays.map((p) => ({ date: localDate(p.at), amount: 1 })),
    12,
  )
  const year = new Date().getFullYear()
  const thisYear = plays.filter((p) => new Date(p.at).getFullYear() === year).length
  const playedCount = rows.length - stats.never.length
  const forgotten = [...stats.dusty, ...stats.never]
  const dated = new Map(library?.items.map((i) => [i.instanceId, i]))
  const turning = anniversaries(library?.items ?? [])

  const nudge = ids && (ids.count === undefined || ids.last === undefined) && (
    <Notice tone="info">
      Add Play Count and Last Played fields on Discogs to save your plays there too.{' '}
      <Link href="/setup" className="font-medium underline underline-offset-2">
        Set them up
      </Link>
    </Notice>
  )

  // plays of records that are gone still count, though there's nothing left to list
  if (!all.recent.length && !all.mostPlayed.length && !plays.length) {
    return (
      <div className="max-w-xl space-y-4">
        {nudge}
        <Card className="space-y-3">
          <p className="font-semibold">Nothing played yet</p>
          <p className="text-sm text-stone-500">Tap Log a play on a record, or scan it in Play mode.</p>
          <Link href="/scan?mode=play" className={buttonClass('secondary', 'w-full')}>
            Scan what’s playing
          </Link>
        </Card>
      </div>
    )
  }

  const sections: Record<ListeningKey, ReactNode> = {
    totals: (
      <Section>
        <div className="grid grid-cols-3 gap-3">
          <Tile label="This month" value={months.at(-1)!.total} />
          <Tile label="This year" value={thisYear} />
          <Tile label={`of ${rows.length} played`} value={playedCount} />
        </div>
      </Section>
    ),
    month: (
      <Section title="Plays by month">
        <Card>
          <MonthBars months={months} text={(n) => plural(n, 'play')} short={String} now />
        </Card>
      </Section>
    ),
    most: all.mostPlayed.length > 0 && (
      <Section title="Most played">
        <RecordList rows={all.mostPlayed.slice(0, TOP).map((r) => ({ item: r.item, right: plural(r.count, 'play') }))} />
      </Section>
    ),
    stylus: <Stylus />,
    recent: all.recent.length > 0 && (
      <Section title="Recently played">
        <RecordList rows={all.recent.slice(0, TOP).map((r) => ({ item: r.item, right: dayAgo(r.last!) }))} />
      </Section>
    ),
    dusty: forgotten.length > 0 && (
      <Section title="Not played in a year">
        {stats.dusty.length > 0 && <RecordList rows={stats.dusty.slice(0, TOP).map((r) => ({ item: r.item, right: dayAgo(r.last!) }))} />}
        <div className="flex items-center justify-between gap-3 px-1">
          <p className="text-sm text-stone-500">{stats.never.length > 0 && `${stats.never.length} never played`}</p>
          <Button variant="secondary" size="sm" className="shrink-0" onClick={() => setPicking(true)}>
            <Dices size={16} aria-hidden />
            Pick one
          </Button>
        </div>
        {picking && (
          <PlayPicker
            items={forgotten.map((r) => dated.get(r.item.instanceId) ?? r.item)}
            steady
            scope={`${plural(forgotten.length, 'record')} not played in a year`}
            onClose={() => setPicking(false)}
          />
        )}
      </Section>
    ),
    anniversaries: turning.length > 0 && (
      <Section title="Anniversaries this month">
        <RecordList rows={turning.slice(0, TOP).map(({ item, years }) => ({ item, right: `${years} years` }))} />
      </Section>
    ),
  }

  return (
    <ChartColumns store={listeningLayout} sections={sections} first={nudge && <div className="mb-4">{nudge}</div>}>
      <p className="lg:col-span-2">
        <DiscogsCredit url={discogsCollection(username)} />
      </p>
    </ChartColumns>
  )
}
