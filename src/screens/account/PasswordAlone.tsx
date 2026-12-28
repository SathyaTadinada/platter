import { useState, type FormEvent } from 'react'
import { MIN_ALONE, PasswordInput } from '../../components/PasswordField'
import { Sheet } from '../../components/Sheet'
import { Button, Notice } from '../../components/ui'
import { useCloud } from '../../hooks/cloud'
import { statusOf } from '../../lib/cloudApi'
import { explain } from './shared'

// Turning on "Sign in without Discogs" for the password that's already set. It has to be typed, since it's what
// locks the sign-in and Platter doesn't have it.
export function PasswordAlone({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<unknown> }) {
  const cloud = useCloud()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; wrong: boolean } | null>(null)

  async function save(e?: FormEvent) {
    e?.preventDefault()
    if (busy || !password) return
    if (password.length < MIN_ALONE) {
      setError({ text: `This needs a password with at least ${MIN_ALONE} characters. Change yours first.`, wrong: false })
      return
    }
    setBusy(true)
    setError(null)
    try {
      await cloud.setPasswordAlone(password)
      await onSaved().catch(() => {})
      onClose()
    } catch (e) {
      const text = statusOf(e) === 423 ? 'Too many wrong passwords today. Try again tomorrow.' : explain(e, 'Incorrect password.')
      setError(text ? { text, wrong: statusOf(e) === 401 } : null)
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Sign in without Discogs"
      bodyClassName="p-4"
      width="md"
      onClose={onClose}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save()} disabled={busy || !password}>
            {busy ? 'Turning on…' : 'Turn on'}
          </Button>
        </div>
      }
    >
      <form className="space-y-4 py-2" onSubmit={save}>
        <p className="text-sm text-stone-600 dark:text-stone-300">Sign in to Platter with just your password, no Discogs login needed.</p>
        <input value={cloud.username} readOnly autoComplete="username" className="hidden" aria-hidden />
        <PasswordInput
          label="Your Platter password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          invalid={error?.wrong}
        />
        {error && <Notice tone="error">{error.text}</Notice>}
      </form>
    </Sheet>
  )
}
