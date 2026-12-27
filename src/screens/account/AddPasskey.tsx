import { useState } from 'react'
import { Sheet } from '../../components/Sheet'
import { toast } from '../../components/Toaster'
import { Button, Notice } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { AloneSwitch } from './AloneSwitch'
import { explain } from './shared'

export function AddPasskey({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<unknown> }) {
  const cloud = useCloud()
  const [alone, setAlone] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add() {
    setBusy(true)
    setError(null)
    try {
      const works = await cloud.addPasskey(alone)
      if (works) toast('Passkey added', { tone: 'success' })
      else toast('Passkey added, but it can’t sign in without Discogs')
      onClose()
      await onSaved().catch(() => {})
    } catch (e) {
      setError(explain(e))
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Add a passkey"
      bodyClassName="p-4"
      width="md"
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={add} disabled={busy}>
            {busy ? 'Adding…' : 'Continue'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 py-2">
        <AloneSwitch way="passkey" checked={alone} onChange={setAlone} />
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </Sheet>
  )
}
