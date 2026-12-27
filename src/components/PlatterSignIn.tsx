import { useState, type FormEvent } from 'react'
import { useLocation } from 'wouter'
import { useSession } from '../hooks/session'
import { statusOf } from '../lib/cloud'
import { passkeysHere } from '../lib/passkeys'
import { signInWithPasskey, signInWithPassword } from '../lib/signIn'
import type { Session } from '../db/db'
import { fieldClass, PasswordInput } from './PasswordField'
import { Button, Card, Notice } from './ui'

type Way = 'password' | 'passkey'

function problem(way: Way, e: unknown): string | null {
  // the passkey prompt was closed
  if ((e as Error).name === 'NotAllowedError') return null
  const status = statusOf(e)
  if (status === 401) return way === 'password' ? 'Incorrect username or password.' : 'That passkey isn’t on a Platter account.'
  if (status === 409)
    return way === 'password'
      ? 'Your password doesn’t work here yet. Log in with Discogs, then set it again in your Platter account.'
      : 'That passkey doesn’t work here yet. Log in with Discogs, then turn on “Sign in without Discogs” for it in your Platter account.'
  return (e as Error).message
}

// Getting in from the welcome screen with a Platter password or passkey that keeps the Discogs sign-in
export function PlatterSignIn({ onCancel }: { onCancel: () => void }) {
  const { setSession } = useSession()
  const [, navigate] = useLocation()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState<Way | null>(null)
  const [error, setError] = useState<{ text: string; wrong: boolean } | null>(null)

  async function go(way: Way, signIn: () => Promise<Session>) {
    if (busy) return
    setBusy(way)
    setError(null)
    try {
      const session = await signIn()
      // see GetIn: a field removed while focused leaves password managers' icons floating
      ;(document.activeElement as HTMLElement | null)?.blur()
      navigate('/', { replace: true })
      setSession(session)
    } catch (e) {
      const text = problem(way, e)
      setError(text ? { text, wrong: way === 'password' && statusOf(e) === 401 } : null)
      setBusy(null)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (name.trim() && password) go('password', () => signInWithPassword(name, password))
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
          <Button type="submit" disabled={Boolean(busy) || !name.trim() || !password}>
            {busy === 'password' ? 'Signing in…' : 'Sign in'}
          </Button>
        </div>
        {passkeysHere() && (
          <Button variant="secondary" className="w-full" disabled={Boolean(busy)} onClick={() => go('passkey', signInWithPasskey)}>
            {busy === 'passkey' ? 'Signing in…' : 'Use a passkey'}
          </Button>
        )}
      </form>
    </Card>
  )
}
