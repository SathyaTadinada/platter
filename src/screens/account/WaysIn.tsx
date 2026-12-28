import { Fingerprint, KeyRound, LogIn, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button, Card, List, Row, Section, Switch } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import type { AccountInfo, PasskeyInfo } from '../../lib/cloudApi'
import { passkeysHere } from '../../lib/passkeys'
import { timeAgo } from '../../lib/time'
import { AddPasskey } from './AddPasskey'
import { ChangePassword } from './ChangePassword'
import { EditPasskey } from './EditPasskey'
import { PasswordAlone } from './PasswordAlone'
import { created, type Attempt } from './shared'

// The password and passkeys
export function WaysIn({
  account,
  passkeys,
  attempt,
  reload,
}: {
  account: AccountInfo | null
  passkeys: PasskeyInfo[] | null
  attempt: Attempt
  reload: () => Promise<void>
}) {
  const cloud = useCloud()
  const [changing, setChanging] = useState(false)
  const [turningOn, setTurningOn] = useState(false)
  const [editing, setEditing] = useState<PasskeyInfo | null>(null)
  const [adding, setAdding] = useState(false)
  // offered once, right after making the account
  const [offer, setOffer] = useState(() => created.now && passkeysHere())
  const putAway = () => {
    created.now = false
    setOffer(false)
  }
  const newPasskey = () => {
    putAway()
    setAdding(true)
  }

  return (
    <>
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
            await attempt(() => task().then(reload))
          }}
        />
      )}

      {offer && (
        <Section>
          <Card>
            <div className="space-y-3">
              <p>Add a passkey as another way to sign in to your Platter account.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={putAway}>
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
          {account?.password && (
            <Row
              icon={<LogIn size={20} />}
              label="Sign in without Discogs"
              trailing={
                <Switch
                  label="Sign in without Discogs"
                  checked={account.alone}
                  onChange={(on) => (on ? setTurningOn(true) : attempt(() => cloud.setPasswordAlone(null).then(reload)))}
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
          {passkeysHere() && <Row icon={<Plus size={20} />} label="Add a passkey" onClick={newPasskey} />}
        </List>
      </Section>
    </>
  )
}
