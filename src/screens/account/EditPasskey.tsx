import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { fieldClass } from '../../components/PasswordField'
import { Sheet } from '../../components/Sheet'
import { Button } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import type { PasskeyInfo } from '../../lib/cloudApi'
import { passkeysHere } from '../../lib/passkeys'
import { AloneSwitch } from './AloneSwitch'

export function EditPasskey({
  passkey,
  onClose,
  onChange,
}: {
  passkey: PasskeyInfo
  onClose: () => void
  onChange: (task: () => Promise<unknown>) => void
}) {
  const { api, setPasskeyAlone } = useCloud()
  const [name, setName] = useState(passkey.name)
  const [removing, setRemoving] = useState(false)
  const [alone, setAlone] = useState(passkey.alone)
  const renamed = name.trim() !== passkey.name
  const ready = Boolean(name.trim()) && (renamed || alone !== passkey.alone)
  const save = () =>
    onChange(async () => {
      if (alone !== passkey.alone) await setPasskeyAlone(passkey.id, alone)
      if (renamed) await api!.renamePasskey(passkey.id, name)
    })

  if (removing) {
    return (
      <ConfirmDialog
        title={`Remove ${passkey.name}?`}
        action="Remove"
        onConfirm={() => onChange(() => api!.removePasskey(passkey.id))}
        onCancel={() => setRemoving(false)}
      >
        It won’t sign in to your Platter account anymore.
      </ConfirmDialog>
    )
  }
  return (
    <Sheet
      title="Passkey"
      bodyClassName="p-4"
      width="md"
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="destructive" onClick={() => setRemoving(true)}>
            Remove
          </Button>
          <Button onClick={save} disabled={!ready}>
            Save
          </Button>
        </div>
      }
    >
      <form
        className="space-y-4 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) save()
        }}
      >
        <div className="space-y-1.5">
          {/* not "name": Safari offers contacts to any field that mentions one */}
          <label className="block text-sm font-medium" htmlFor="passkey-label">
            Passkey
          </label>
          <input
            id="passkey-label"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="off"
            className={fieldClass}
          />
        </div>
        {(passkeysHere() || passkey.alone) && <AloneSwitch way="passkey" checked={alone} onChange={setAlone} />}
      </form>
    </Sheet>
  )
}
