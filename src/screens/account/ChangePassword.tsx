import { useState } from 'react'
import { MIN_ALONE, NewPassword, newPasswordReady } from '../../components/PasswordField'
import { Sheet } from '../../components/Sheet'
import { toast } from '../../components/Toaster'
import { Button, Notice, Switch } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { explain } from './shared'

export function ChangePassword({
  first,
  alone: before,
  onClose,
  onSaved,
}: {
  first: boolean
  alone: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const cloud = useCloud()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [alone, setAlone] = useState(first || before)
  const min = alone ? MIN_ALONE : undefined
  const ready = newPasswordReady(password, confirm, min)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    setBusy(true)
    setError(null)
    try {
      await cloud.changePassword(password, alone)
      toast(first ? 'Password set' : 'Password changed', { tone: 'success' })
      onSaved()
      onClose()
    } catch (e) {
      setError(explain(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={first ? 'Set a password' : 'Change password'}
      bodyClassName="p-4"
      width="md"
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || !ready}>
            {busy ? 'Saving…' : 'Save'}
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
        <input value={cloud.username} readOnly autoComplete="username" className="hidden" aria-hidden />
        <NewPassword
          label={first ? 'Password' : 'New password'}
          value={password}
          onChange={setPassword}
          confirm={confirm}
          onConfirmChange={setConfirm}
          min={min}
        />
        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-800">
          <div className="min-w-0 flex-1">
            <p>Sign in without Discogs</p>
            <p className="mt-0.5 text-sm text-stone-500">Saves your Discogs sign-in, encrypted so only this password opens it.</p>
          </div>
          <Switch label="Sign in without Discogs" checked={alone} onChange={setAlone} />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Sheet>
  )
}
