import { Plus } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { PairingCodeDisplay } from '../../components/PairingCode'
import { Sheet } from '../../components/Sheet'
import { Button, List, Row, Section } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import type { DeviceInfo } from '../../lib/cloudApi'
import { Device } from './Device'
import type { Attempt } from './shared'

// The devices signed in to the account, and adding another
export function Devices({ devices, attempt, reload }: { devices: DeviceInfo[]; attempt: Attempt; reload: () => Promise<void> }) {
  const cloud = useCloud()
  const [pairing, setPairing] = useState<{ code: string; expiresAt: number } | null>(null)
  const [signingOut, setSigningOut] = useState<DeviceInfo | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const newCode = () => attempt(async () => setPairing(await cloud.pair()))

  return (
    <>
      {signingOut && (
        <ConfirmDialog
          title={`Sign out ${signingOut.name ?? 'that device'}?`}
          action="Sign out"
          onConfirm={() => {
            const id = signingOut.id
            setSigningOut(null)
            attempt(() => cloud.api!.removeDevice(id).then(reload))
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
      <Section title="Devices">
        <List>
          {devices.map((d) => (
            <Device
              key={d.id}
              device={d}
              editing={renaming === d.id}
              onEdit={() => setRenaming(d.id)}
              onDone={() => setRenaming(null)}
              onRename={(name) => {
                setRenaming(null)
                attempt(() => cloud.api!.renameDevice(d.id, name).then(reload))
              }}
              onSignOut={() => setSigningOut(d)}
            />
          ))}
          <Row icon={<Plus size={20} />} label="Add a device" onClick={newCode} />
        </List>
      </Section>
    </>
  )
}
