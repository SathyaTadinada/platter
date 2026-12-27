import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { Disc3 } from 'lucide-react'
import { startOAuth } from '../auth/oauthFlow'
import { PasswordSignIn } from '../components/PasswordSignIn'
import { Button, Card, ExternalLink, Notice } from '../components/ui'
import { useLogoSpin } from '../hooks/logoSpin'
import { useSession } from '../hooks/session'
import { signInWithToken, tokenProblem } from '../lib/signIn'

export function Welcome({ error }: { error?: string }) {
  const logo = useLogoSpin()
  const [form, setForm] = useState<'token' | 'password' | null>(null)
  // Back from a form puts focus on the button that opened it
  const buttons = useRef<HTMLDivElement>(null)
  const last = useRef(form)
  useEffect(() => {
    if (!form && last.current) buttons.current?.querySelector<HTMLElement>(`[data-form="${last.current}"]`)?.focus()
    last.current = form
  }, [form])
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  // after signing out, the tab would otherwise keep the last page's name
  useEffect(() => {
    document.title = 'Platter'
  }, [])

  const { setSession } = useSession()
  async function tryDemo() {
    const { enterDemo } = await import('../demo')
    setSession(await enterDemo())
  }

  async function logIn() {
    setStarting(true)
    setStartError(null)
    try {
      await startOAuth() // navigates away to Discogs
    } catch (e) {
      setStartError((e as Error).message)
      setStarting(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center px-6 pt-[max(env(safe-area-inset-top),1.5rem)] pb-[max(env(safe-area-inset-bottom),1.5rem)]">
      <main className="flex w-full flex-1 items-center justify-center gap-20">
        <div className="flex w-full max-w-sm flex-col items-center text-center">
          <div className="flex flex-col items-center" {...logo.hover}>
            <Disc3 size={56} strokeWidth={1.5} {...logo.disc} aria-hidden />
            <h1 className="mt-4 text-4xl font-bold tracking-tight">Platter</h1>
          </div>
          <p className="mt-2 text-stone-500">Scan your records into Discogs.</p>
          <p className="mt-4 text-sm text-stone-500">See what they’re worth, log what you play, and share your collection.</p>

          <div ref={buttons} className="mt-10 w-full space-y-3 text-left">
            {(startError ?? error) && <Notice tone="error">{startError ?? error}</Notice>}
            {form === 'token' ? (
              <TokenForm onCancel={() => setForm(null)} />
            ) : form === 'password' ? (
              <PasswordSignIn onCancel={() => setForm(null)} />
            ) : (
              <>
                <Button className="w-full" onClick={logIn} disabled={starting}>
                  {starting ? 'Opening Discogs…' : 'Log in with Discogs'}
                </Button>
                {__ACCOUNTS__ && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    data-form="password"
                    onClick={() => setForm('password')}
                    disabled={starting}
                  >
                    Use your Platter password
                  </Button>
                )}
                <p className="flex items-center justify-center gap-2 py-1 text-sm text-stone-500">
                  <button
                    type="button"
                    data-form="token"
                    onClick={() => setForm('token')}
                    className="py-1 hover:text-stone-700 dark:hover:text-stone-300"
                  >
                    Use a personal access token
                  </button>
                  <span aria-hidden>·</span>
                  <button type="button" onClick={tryDemo} className="py-1 hover:text-stone-700 dark:hover:text-stone-300">
                    Try the demo
                  </button>
                </p>
                <p className="text-center text-sm text-stone-500">
                  New to Discogs? <ExternalLink href="https://www.discogs.com/users/create">Create an account</ExternalLink>
                </p>
              </>
            )}
          </div>
        </div>
        {/* what it looks like, where there's room for it */}
        <div className="hidden w-[280px] shrink-0 lg:block">
          <img
            src="/welcome/collection-light.webp"
            alt="A record collection in Platter"
            width={280}
            height={609}
            className="rounded-[2.75rem] shadow-xl ring-1 ring-stone-900/10 dark:hidden"
          />
          <img
            src="/welcome/collection-dark.webp"
            alt="A record collection in Platter"
            width={280}
            height={609}
            className="hidden rounded-[2.75rem] shadow-xl ring-1 ring-white/10 dark:block"
          />
        </div>
      </main>

      <p className="text-xs text-stone-500">
        Free and open source ·{' '}
        <Link href="/privacy" className="underline underline-offset-2">
          Privacy
        </Link>
      </p>
    </div>
  )
}

function TokenForm({ onCancel }: { onCancel: () => void }) {
  const { setSession } = useSession()
  const [, navigate] = useLocation()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const session = await signInWithToken(token.trim())
      navigate('/', { replace: true })
      setSession(session)
    } catch (err) {
      setError(tokenProblem(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <ol className="list-decimal space-y-2 pl-5 text-sm">
        <li>
          Open <ExternalLink href="https://www.discogs.com/settings/developers">Discogs developer settings</ExternalLink>
        </li>
        <li>
          Agree to the API terms and choose <b>Generate new token</b>
        </li>
        <li>Copy the token and paste it here</li>
      </ol>
      <form onSubmit={submit} className="space-y-3">
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          type="password"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="Paste your token"
          aria-label="Personal access token"
          autoFocus
          className="min-h-12 w-full rounded-xl border border-stone-300 bg-transparent px-3 dark:border-stone-700"
        />
        {error && <Notice tone="error">{error}</Notice>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Back
          </Button>
          <Button type="submit" disabled={busy || token.trim().length < 20}>
            {busy ? 'Checking…' : 'Continue'}
          </Button>
        </div>
      </form>
      <p className="text-xs text-stone-500">The token is saved only on this device. Delete it on Discogs to cut off access.</p>
    </Card>
  )
}
