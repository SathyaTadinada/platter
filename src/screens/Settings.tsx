import {
  AudioLines,
  Boxes,
  Radio,
  Disc3,
  Download,
  FileDown,
  FileUp,
  Info,
  ListChecks,
  LibraryBig,
  LogOut,
  MessageSquareWarning,
  MonitorDown,
  RefreshCw,
  Tag,
  Timer,
  Upload,
  ShieldCheck,
} from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { useInstallPrompt } from '../components/InstallHint'
import { ProfileLink } from '../components/Profile'
import { endsPage, IconButton, List, Notice, Row, Screen, Section, Segmented, Switch } from '../components/ui'
import { db, getSetting, setSetting } from '../db/db'
import { useKept } from '../db/kept'
import { useCloud, useYourPage } from '../hooks/cloud'
import { useHousehold } from '../hooks/household'
import { setPriceBasis, usePriceBasis } from '../hooks/priceBasis'
import { useExportCollection } from '../hooks/exportCollection'
import { useSignedIn } from '../hooks/session'
import { useSignOut } from '../hooks/signOut'
import { useSync } from '../hooks/sync'
import { useAsync } from '../hooks/useAsync'
import { useCollectionMeta } from '../hooks/useCollectionMeta'
import { askForFields } from '../hooks/useFields'
import { download, today } from '../lib/download'
import { exportLocalData, importLocalData } from '../lib/exportData'
import { FIELD_SPECS } from '../lib/fields'
import { LASTFM_KEY } from '../api/lastfm'
import { REPORT } from '../lib/repo'
import { LASTFM_SETTING, LISTENBRAINZ_KEY, type LastfmSettings, type ListenBrainzSettings } from '../lib/plays'
import { libraryItems } from '../lib/masters'
import { setSideTimer, sideTimerOn, subscribeSide } from '../lib/sideTimer'
import { timeAgo } from '../lib/time'
import { plural } from '../lib/format'
import { Appearance } from './settings/Appearance'
import { SignOutDialog } from './settings/SignOutDialog'

const BACKED_UP_KEY = 'backedUpAt'
const LOGGED_IN = { demo: 'Sample collection', oauth: 'Logged in with Discogs', token: 'Using a personal access token' }
const shortDay = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export function Settings() {
  const { session, client } = useSignedIn()
  const sync = useSync()
  const basis = usePriceBasis()
  const timing = useSyncExternalStore(subscribeSide, sideTimerOn)
  const [leaving, setLeaving] = useState(false)
  // kept here so the dialog still says so when it's opened again
  const [backedUp, setBackedUp] = useState(false)
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const install = useInstallPrompt()
  const demo = session.kind === 'demo'
  const yours = useYourPage()
  const cloud = useCloud()
  const invites = useHousehold().state?.invites.length ?? 0
  const crates = useCollectionMeta().data?.folders.length
  const lb = useKept(LISTENBRAINZ_KEY, async () => (await getSetting<ListenBrainzSettings>(LISTENBRAINZ_KEY)) ?? null, [])
  const fm = useKept(LASTFM_SETTING, async () => (await getSetting<LastfmSettings>(LASTFM_SETTING)) ?? null, [])

  const stats = useKept(
    'settings',
    async () => ({
      records: await db.collection.count(),
      wants: await db.wants.count(),
      syncedAt: (await db.settings.get('collectionSyncedAt'))?.value as number | undefined,
      backedUpAt: (await db.settings.get(BACKED_UP_KEY))?.value as number | undefined,
      // what a backup would save that Discogs doesn't have
      plays: await db.plays.count(),
      covers: await db.covers.count(),
      values: await db.valueHistory.count(),
    }),
    [],
  )
  const kept = { plays: stats?.plays, covers: stats?.covers, value: stats?.values }
  const onlyHere = (Object.keys(kept) as (keyof typeof kept)[]).some((k) => kept[k] && (!cloud.enabled || cloud.off.includes(k)))
  const fields = useAsync(
    async () => (await askForFields(client, session.username)).filter((m) => m.field && !m.spec.optional).length,
    [client, session.username],
    'fieldsSetUp',
  )

  const signOut = useSignOut()
  const exportCollection = useExportCollection()

  async function exportBackup() {
    download(`platter-${today()}.json`, JSON.stringify(await exportLocalData(), null, 2), 'application/json')
    await setSetting(BACKED_UP_KEY, Date.now())
  }

  async function doImport(file: File) {
    try {
      const n = await importLocalData(JSON.parse(await file.text()))
      setMessage({ tone: 'success', text: `Imported ${plural(n, 'item')}.` })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof SyntaxError ? 'Platter can’t read that file.' : (e as Error).message })
    }
  }

  return (
    <Screen title="Settings" width="wide">
      {leaving && (
        <SignOutDialog
          onlyHere={onlyHere}
          backedUp={backedUp}
          onBackUp={async () => {
            await exportBackup()
            setBackedUp(true)
          }}
          onCancel={() => setLeaving(false)}
        />
      )}
      <div className={`lg:grid lg:grid-cols-2 lg:gap-x-8 ${endsPage}`}>
        <div>
          <Section title="Account">
            <List>
              <li>
                <ProfileLink
                  // the same place as the picture in the sidebar, which phones don't have
                  to={yours}
                  chevron={Boolean(yours)}
                  // says where it goes when that's your profile, otherwise how you're logged in
                  detail={session.expired ? 'Needs logging in again' : yours?.startsWith('/u/') ? 'Your profile' : LOGGED_IN[session.kind]}
                  className="px-4 py-2.5 hover:bg-stone-50 dark:hover:bg-stone-800/50"
                />
              </li>
              {cloud.available && (
                <Row
                  icon={<Disc3 size={20} />}
                  label="Platter account"
                  detail={cloud.enabled ? (cloud.syncedAt ? `Synced ${timeAgo(cloud.syncedAt)}` : 'On') : undefined}
                  value={cloud.enabled ? invites > 0 && plural(invites, 'invitation') : 'Off'}
                  href="/account"
                  dot={cloud.enabled && invites > 0}
                />
              )}
              <Row
                icon={<LogOut size={20} />}
                label={demo ? 'Leave demo' : 'Sign out'}
                danger
                onClick={() => (demo ? signOut() : setLeaving(true))}
              />
            </List>
          </Section>

          <Section title="Collection">
            <List>
              <Row
                icon={<LibraryBig size={20} />}
                label={stats ? plural(stats.records, 'record') : 'Collection'}
                detail={
                  sync.running
                    ? `${sync.label}…`
                    : !stats
                      ? undefined
                      : stats.syncedAt
                        ? `Updated ${timeAgo(stats.syncedAt)}`
                        : 'Not updated yet'
                }
                trailing={
                  <IconButton label="Update now" disabled={sync.running} onClick={() => sync.refresh()}>
                    <RefreshCw size={20} className={sync.running ? 'animate-spin' : ''} />
                  </IconButton>
                }
              />
              <Row icon={<Boxes size={20} />} label="Crates" value={crates !== undefined ? String(crates) : undefined} href="/crates" />
              <Row
                icon={<ListChecks size={20} />}
                label="Collection fields"
                value={fields.data !== undefined ? `${fields.data} of ${FIELD_SPECS.filter((s) => !s.optional).length} set up` : undefined}
                href="/setup"
              />
              <Row
                icon={<Tag size={20} />}
                label="Prices"
                trailing={
                  <Segmented
                    label="Prices"
                    size="sm"
                    options={[
                      { value: 'lowest', label: 'Lowest listing' },
                      { value: 'suggested', label: 'Suggested' },
                    ]}
                    value={basis}
                    onChange={setPriceBasis}
                  />
                }
              />
            </List>
            <List>
              <Row icon={<FileUp size={20} />} label="Import collection" detail="From a Discogs export file" href="/import" />
              <Row
                icon={<FileDown size={20} />}
                label="Export collection"
                detail="A CSV in the same format as Discogs"
                onClick={() => exportCollection(libraryItems())}
              />
            </List>
            {sync.error && <Notice tone="error">{sync.error}</Notice>}
          </Section>
        </div>
        <div>
          <Section title="Appearance">
            <Appearance />
          </Section>

          <Section title="Listening">
            <List>
              <Row
                icon={<Timer size={20} />}
                label="Side timer"
                trailing={<Switch label="Side timer" checked={timing} onChange={setSideTimer} />}
              />
              {!demo && LASTFM_KEY && (
                <Row
                  icon={<AudioLines size={20} />}
                  label="Last.fm"
                  value={fm ? (fm.expired ? 'Connect again' : fm.enabled ? fm.user : 'Paused') : 'Off'}
                  href="/lastfm"
                />
              )}
              {!demo && (
                <Row
                  icon={<Radio size={20} />}
                  label="ListenBrainz"
                  value={lb ? (lb.enabled ? lb.user : 'Paused') : 'Off'}
                  href="/listenbrainz"
                />
              )}
            </List>
          </Section>

          <Section title="Your data">
            <List>
              <Row
                icon={<Download size={20} />}
                label="Back up to a file"
                detail={stats?.backedUpAt ? `Last backed up ${shortDay(stats.backedUpAt)}` : 'Not backed up yet'}
                onClick={exportBackup}
              />
              <Row
                icon={<Upload size={20} />}
                label="Restore from a file"
                detail="A Platter backup"
                onClick={() => fileRef.current?.click()}
              />
            </List>
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) doImport(f)
                e.target.value = ''
              }}
            />
          </Section>

          <Section>
            <List>
              {install && <Row icon={<MonitorDown size={20} />} label="Install Platter" onClick={install} />}
              <Row icon={<MessageSquareWarning size={20} />} label="Report a problem" href={REPORT} />
              <Row icon={<Info size={20} />} label="About" href="/about" />
              <Row icon={<ShieldCheck size={20} />} label="Privacy policy" href="/privacy" />
            </List>
          </Section>
        </div>
      </div>
    </Screen>
  )
}
