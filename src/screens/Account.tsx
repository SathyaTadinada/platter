import { House, Trash2, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { endsPage, List, Row, Screen, Section } from '../components/ui'
import { useKeptState } from '../db/kept'
import { useCloud } from '../hooks/cloud'
import { useHousehold } from '../hooks/household'
import type { AccountInfo, DeviceInfo, PasskeyInfo } from '../lib/cloudApi'
import { andList, plural } from '../lib/format'
import { Devices } from './account/Devices'
import { GetIn } from './account/GetIn'
import { ProfileActions, ProfileArea, ProfileShows } from './account/ProfileArea'
import { explain } from './account/shared'
import { Sync } from './account/Sync'
import { WaysIn } from './account/WaysIn'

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
  const [deleting, setDeleting] = useState(false)
  const attempt = async (task: () => Promise<unknown>) => {
    setError(null)
    try {
      await task()
    } catch (e) {
      setError(explain(e))
    }
  }

  const deleteRow = (
    <Section>
      <List>
        <Row icon={<Trash2 size={20} />} label="Delete account" danger onClick={() => setDeleting(true)} />
      </List>
    </Section>
  )

  return (
    <>
      <ProfileArea onError={(e) => setError(explain(e))} />
      <div className={`${columns} ${endsPage}`}>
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

        {/* left: what the profile shows, and what this device syncs. Right: the ways in, the devices that
            are in, and the household */}
        <div>
          <ProfileShows onError={(e) => setError(explain(e))} />
          <Sync attempt={attempt} error={error ?? cloud.error ?? null} />
          {/* under Sync on wide screens, where that column is the shorter one */}
          <div className="hidden lg:block">{deleteRow}</div>
        </div>

        <div>
          <WaysIn account={account} passkeys={passkeys} attempt={attempt} reload={reload} />
          {devices && <Devices devices={devices} attempt={attempt} reload={reload} />}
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
