import { Database, Headphones, Image, Layers, Radio, RefreshCw, SlidersHorizontal, TrendingUp } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Category } from '../../../worker/categories'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { ExpandRow, howMany, List, Notice, Row, Section, Switch } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { useEdits } from '../../hooks/useEdits'
import { timeAgo } from '../../lib/time'
import type { Attempt } from './shared'

// Album years, record lengths, and the barcode index ('catalog') aren't listed: they're public catalog
// data that only makes a new device quicker to set up, so they always sync
const CATEGORIES: { id: Category; label: string; icon: ReactNode }[] = [
  { id: 'plays', label: 'Plays', icon: <Headphones size={20} /> },
  { id: 'value', label: 'Value history', icon: <TrendingUp size={20} /> },
  { id: 'covers', label: 'Cover picks', icon: <Image size={20} /> },
  { id: 'batch', label: 'Batch', icon: <Layers size={20} /> },
  { id: 'settings', label: 'Settings and appearance', icon: <SlidersHorizontal size={20} /> },
  { id: 'listenbrainz', label: 'Scrobbling connections', icon: <Radio size={20} /> },
]

// What this device syncs. error: whatever went wrong on the page, which shows here.
export function Sync({ attempt, error }: { attempt: Attempt; error: string | null }) {
  const cloud = useCloud()
  const [stopping, setStopping] = useState<(typeof CATEGORIES)[number] | null>(null)
  const editOff = useEdits(cloud.off, cloud.setOff)
  const setCategory = (c: Category, on: boolean) =>
    attempt(() => editOff((off) => (on ? off.filter((x) => x !== c) : [...off, c]).filter((x) => x !== 'catalog')))
  const status = cloud.running ? 'Syncing…' : cloud.syncedAt ? `Synced ${timeAgo(cloud.syncedAt)}` : undefined

  return (
    <>
      {stopping && (
        <ConfirmDialog
          title={`Stop syncing ${stopping.label.toLowerCase()}?`}
          action="Stop syncing"
          onConfirm={() => {
            setCategory(stopping.id, false)
            setStopping(null)
          }}
          onCancel={() => setStopping(null)}
        >
          This deletes the synced copy from Platter’s server. Your devices keep their own copies.
        </ConfirmDialog>
      )}
      <Section title="Sync">
        <List>
          <li className="flex min-h-13 items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <span className="block">Sync this device</span>
              {status && <span className="block text-sm text-stone-500">{status}</span>}
            </div>
            <button
              type="button"
              aria-label="Sync now"
              title="Sync now"
              disabled={cloud.running}
              onClick={() => cloud.syncNow()}
              className="rounded-full p-2 text-stone-600 hover:bg-stone-100 disabled:opacity-40 dark:text-stone-300 dark:hover:bg-stone-800"
            >
              <RefreshCw size={20} className={cloud.running ? 'animate-spin' : ''} />
            </button>
            <Switch label="Sync this device" checked onChange={() => attempt(cloud.leave)} />
          </li>
        </List>
        <List>
          <ExpandRow
            icon={<Database size={20} />}
            label="Synced data"
            value={howMany(
              CATEGORIES.filter((c) => !cloud.off.includes(c.id)).map((c) => c.label),
              CATEGORIES.map((c) => c.label),
            )}
          >
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">
              {CATEGORIES.map((c) => (
                <Row
                  key={c.id}
                  icon={c.icon}
                  label={c.label}
                  trailing={
                    <Switch
                      label={c.label}
                      checked={!cloud.off.includes(c.id)}
                      onChange={(on) => (on ? setCategory(c.id, true) : setStopping(c))}
                    />
                  }
                />
              ))}
            </ul>
          </ExpandRow>
        </List>
        {error && <Notice tone="error">{error}</Notice>}
      </Section>
    </>
  )
}
