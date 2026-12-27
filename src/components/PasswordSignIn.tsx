import { useState, type FormEvent } from 'react'
import { useLocation } from 'wouter'
import { useSession } from '../hooks/session'
import { statusOf } from '../lib/cloud'
import { signInWithPassword } from '../lib/signIn'
import { fieldClass, PasswordInput } from './PasswordField'
import { Button, Card, Notice } from './ui'

// Getting in from the welcome screen with a Platter password, for an account that keeps its Discogs sign-in
export function PasswordSignIn({ onCancel }: { onCancel: () => void }) {
  const { setSession } = useSession()
  const [, navigate] = useLocation()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; wrong: boolean } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !name.trim() || !password) return
    setBusy(true)
    setError(null)
    try {
      const session = await signInWithPassword(name, password)
      // see GetIn: a field removed while focused leaves password managers' icons floating
      ;(document.activeElement as HTMLElement | null)?.blur()
      navigate('/', { replace: true })
      setSession(session)
    } catch (err) {
      const status = statusOf(err)
      setError({
        wrong: status === 401,
        text:
          status === 401
            ? 'Incorrect username or password.'
            : status === 409
              ? 'Your password doesn’t work here yet. Log in with Discogs, then set it again in your Platter account.'
              : (err as Error).message,
      })
      setBusy(false)
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="welcome-username" className="block text-sm font-medium">
            Discogs username
          </label>
          <input
            id="welcome-username"
            name="username"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className={fieldClass}
          />
        </div>
        <PasswordInput
          label="Platter password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          invalid={error?.wrong}
        />
        {error && <Notice tone="error">{error.text}</Notice>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Back
          </Button>
          <Button type="submit" disabled={busy || !name.trim() || !password}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
        </div>
      </form>
    </Card>
  )
}
