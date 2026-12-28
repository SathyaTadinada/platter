import {
  Fingerprint,
  Headphones,
  House,
  Image,
  KeyRound,
  Layers,
  LogIn,
  Database,
  Plus,
  Radio,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Category } from '../../worker/categories'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { PairingCodeDisplay } from '../components/PairingCode'
import { Sheet } from '../components/Sheet'
import { Button, Card, endsPage, ExpandRow, howMany, List, Notice, Row, Screen, Section, Switch } from '../components/ui'
import { useCloud } from '../hooks/cloud'
import { useHousehold } from '../hooks/household'
import { useEdits } from '../hooks/useEdits'
import type { AccountInfo, DeviceInfo, PasskeyInfo } from '../lib/cloud'
import { andList, plural } from '../lib/format'
import { passkeysHere } from '../lib/passkeys'
import { timeAgo } from '../lib/time'
import { AddPasskey } from './account/AddPasskey'
import { ChangePassword } from './account/ChangePassword'
import { Device } from './account/Device'
import { EditPasskey } from './account/EditPasskey'
import { GetIn } from './account/GetIn'
import { created, explain } from './account/shared'
import { PasswordAlone } from './account/PasswordAlone'
import { ProfileActions, ProfileArea, ProfileShows } from './account/ProfileArea'
import { useKeptState } from '../db/kept'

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

export function Account() {
  const cloud = useCloud()
  return (
    <Screen title="Platter account" back="/settings" width="wide" actions={<ProfileActions />}>
      {!cloud.available ? null : cloud.enabled ? <SignedIn /> : <GetIn />}
    </Screen>
  )
}

// two columns on wide screens, like Settings
const columns = 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8'

// The account's own details, loaded from the server and loaded again after each change
function useAccountData() {
  const { api } = useCloud()
  const [account, setAccount] = useKeptState<AccountInfo | null>('account', null)
  const [devices, setDevices] = useKeptState<DeviceInfo[] | null>('devices', null)
  const [passkeys, setPasskeys] = useKeptState<PasskeyInfo[] | null>('passkeys', null)
  const reload = useCallback(async () => {
    if (!api) return
    const [a, d, p] = await Promise.all([api.account(), api.devices(), api.passkeys()])
    setAccount(a)
    setDevices(d.devices)
    setPasskeys(p.passkeys)
  }, [api])
  useEffect(() => {
    reload().catch(() => {})
  }, [reload])
  return { account, devices, passkeys, reload }
}

// The way to the household, and who's in it or asking
function HouseholdRow() {
  const { state, others } = useHousehold()
  const value = state?.invites.length
    ? plural(state.invites.length, 'invitation')
    : others.length
      ? andList(others.map((m) => m.username))
      : state?.sent.length
        ? 'Invited'
        : undefined
  return (
    <Section>
      <List>
        <Row icon={<House size={20} />} label="Household" value={value} href="/account/household" dot={Boolean(state?.invites.length)} />
      </List>
    </Section>
  )
}

function SignedIn() {
  const cloud = useCloud()
  const { account, devices, passkeys, reload } = useAccountData()
  const [error, setError] = useState<string | null>(null)
  const [stopping, setStopping] = useState<(typeof CATEGORIES)[number] | null>(null)
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null)
  const [changing, setChanging] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [signingOut, setSigningOut] = useState<DeviceInfo | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [editing, setEditing] = useState<PasskeyInfo | null>(null)
  const [adding, setAdding] = useState(false)
  const [turningOn, setTurningOn] = useState(false)
  const [offer, setOffer] = useState(() => created.now && passkeysHere())
  const attempt = async (task: () => Promise<unknown>) => {
    setError(null)
    try {
      await task()
    } catch (e) {
      setError(explain(e))
    }
  }
  const editOff = useEdits(cloud.off, cloud.setOff)
  const setCategory = (c: Category, on: boolean) =>
    attempt(() => editOff((off) => (on ? off.filter((x) => x !== c) : [...off, c]).filter((x) => x !== 'catalog')))
  const newCode = () => attempt(async () => setPairing(await cloud.pair()))
  const newPasskey = () => {
    created.now = false
    setOffer(false)
    setAdding(true)
  }

  const deleteRow = (
    <Section>
      <List>
        <Row icon={<Trash2 size={20} />} label="Delete account" danger onClick={() => setDeleting(true)} />
      </List>
    </Section>
  )

  const status = cloud.running ? 'Syncing…' : cloud.syncedAt ? `Synced ${timeAgo(cloud.syncedAt)}` : undefined
  const canAddPasskey = passkeysHere()

  return (
    <>
      <ProfileArea onError={(e) => setError(explain(e))} />
      <div className={`${columns} ${endsPage}`}>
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
        {deleting && (
          <ConfirmDialog
            title="Delete your Platter account?"
            action="Delete"
            onConfirm={() => {
              setDeleting(false)
              attempt(cloud.forget)
            }}
            onCancel={() => setDeleting(false)}
          >
            This deletes your account, profile, and synced data from Platter’s server. Your devices stop syncing and keep their own copies.
          </ConfirmDialog>
        )}
        {signingOut && (
          <ConfirmDialog
            title={`Sign out ${signingOut.name ?? 'that device'}?`}
            action="Sign out"
            onConfirm={() => {
              const id = signingOut.id
              setSigningOut(null)
              attempt(async () => {
                await cloud.api!.removeDevice(id)
                await reload()
              })
            }}
            onCancel={() => setSigningOut(null)}
          >
            It won’t sync until it’s signed in again.
          </ConfirmDialog>
        )}
        {pairing && (
          <Sheet
            title="Add a device"
            bodyClassName="p-4"
            width="md"
            onClose={() => setPairing(null)}
            footer={
              <Button variant="secondary" className="w-full" onClick={() => setPairing(null)}>
                Done
              </Button>
            }
          >
            <div className="space-y-6 py-2">
              <p className="text-sm text-stone-600 dark:text-stone-300">
                Enter this code on your other device, in Settings › Platter account.
              </p>
              <PairingCodeDisplay key={pairing.code} code={pairing.code} expiresAt={pairing.expiresAt} onRenew={newCode} />
            </div>
          </Sheet>
        )}
        {changing && (
          <ChangePassword
            first={account?.password === false}
            alone={Boolean(account?.alone)}
            onClose={() => setChanging(false)}
            onSaved={reload}
          />
        )}
        {turningOn && <PasswordAlone onClose={() => setTurningOn(false)} onSaved={reload} />}
        {adding && <AddPasskey onClose={() => setAdding(false)} onSaved={reload} />}
        {editing && (
          <EditPasskey
            passkey={editing}
            onClose={() => setEditing(null)}
            onChange={async (task) => {
              setEditing(null)
              await attempt(async () => {
                await task()
                await reload()
              })
            }}
          />
        )}

        {/* left: what the profile shows, and what this device syncs. Right: the ways in, the devices that
            are in, and the household */}
        <div>
          <ProfileShows onError={(e) => setError(explain(e))} />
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
            {(error ?? cloud.error) && <Notice tone="error">{error ?? cloud.error}</Notice>}
          </Section>
          {/* under Sync on wide screens, where that column is the shorter one */}
          <div className="hidden lg:block">{deleteRow}</div>
        </div>

        <div>
          {offer && (
            <Section>
              <Card>
                <div className="space-y-3">
                  <p>Add a passkey as another way to sign in to your Platter account.</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        created.now = false
                        setOffer(false)
                      }}
                    >
                      Not now
                    </Button>
                    <Button onClick={newPasskey}>Add a passkey</Button>
                  </div>
                </div>
              </Card>
            </Section>
          )}
          <Section title="Sign-in">
            <List>
              <Row
                icon={<KeyRound size={20} />}
                label={account?.password === false ? 'Set a password' : 'Change password'}
                onClick={() => setChanging(true)}
              />
              {account?.password && account.discogsId !== null && (
                <Row
                  icon={<LogIn size={20} />}
                  label="Sign in without Discogs"
                  detail="With your password"
                  trailing={
                    <Switch
                      label="Sign in without Discogs"
                      checked={account.alone}
                      onChange={(on) =>
                        on
                          ? setTurningOn(true)
                          : attempt(async () => {
                              await cloud.setPasswordAlone(null)
                              await reload()
                            })
                      }
                    />
                  }
                />
              )}
              {passkeys?.map((p) => (
                <Row
                  key={p.id}
                  icon={<Fingerprint size={20} />}
                  label={p.name}
                  detail={p.lastUsedAt ? `Last used ${timeAgo(p.lastUsedAt)}` : `Added ${timeAgo(p.createdAt)}`}
                  onClick={() => setEditing(p)}
                />
              ))}
              {canAddPasskey && <Row icon={<Plus size={20} />} label="Add a passkey" onClick={newPasskey} />}
            </List>
          </Section>
          {devices && (
            <Section title="Devices">
              <List>
                {devices.map((d) => (
                  <Device
                    key={d.id}
                    device={d}
                    editing={renaming === d.id}
                    onEdit={() => setRenaming(d.id)}
                    onDone={() => setRenaming(null)}
                    onRename={(name) =>
                      attempt(async () => {
                        await cloud.api!.renameDevice(d.id, name)
                        await reload()
                      })
                    }
                    onSignOut={() => setSigningOut(d)}
                  />
                ))}
                <Row icon={<Plus size={20} />} label="Add a device" onClick={newCode} />
              </List>
            </Section>
          )}
          <HouseholdRow />
          {account?.admin && (
            <Section title="Admin">
              <List>
                <Row icon={<Users size={20} />} label="Members" href="/admin" />
              </List>
            </Section>
          )}
        </div>
      </div>

      {/* last on a phone, so it's never in the middle of the page */}
      <div className="lg:hidden">{deleteRow}</div>
    </>
  )
}
