import { useState } from 'react'
import { validateToken } from '../api/listenbrainz'
import { Connected } from '../components/Connected'
import { fieldClass, Button, ExternalLink, Notice, Screen, Section } from '../components/ui'
import { db, getSetting, setSetting } from '../db/db'
import { useKept } from '../db/kept'
import { LISTENBRAINZ_KEY, type ListenBrainzSettings } from '../lib/plays'

export function ListenBrainz() {
  const saved = useKept(LISTENBRAINZ_KEY, async () => (await getSetting<ListenBrainzSettings>(LISTENBRAINZ_KEY)) ?? null, [])
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function connect(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await validateToken(token.trim())
      if (!r.valid || !r.user) setError('ListenBrainz didn’t accept that token.')
      else await setSetting(LISTENBRAINZ_KEY, { token: token.trim(), user: r.user, enabled: true } satisfies ListenBrainzSettings)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen title="ListenBrainz" back="/settings">
      {saved === undefined ? null : saved ? (
        <Connected
          service="ListenBrainz"
          user={saved.user}
          href={`https://listenbrainz.org/user/${encodeURIComponent(saved.user)}/`}
          enabled={saved.enabled}
          onChange={(on) => setSetting(LISTENBRAINZ_KEY, { ...saved, enabled: on })}
          onDisconnect={() => db.settings.delete(LISTENBRAINZ_KEY)}
        />
      ) : (
        <Section>
          <form onSubmit={connect} className="space-y-3">
            <p className="text-sm text-stone-600 dark:text-stone-300">
              Paste your user token from <ExternalLink href="https://listenbrainz.org/settings/">ListenBrainz settings</ExternalLink>.
            </p>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="User token"
              aria-label="ListenBrainz user token"
              autoComplete="off"
              className={`${fieldClass} font-mono`}
            />
            {error && <Notice tone="error">{error}</Notice>}
            <Button type="submit" className="w-full" disabled={busy || !token.trim()}>
              {busy ? 'Checking…' : 'Connect'}
            </Button>
          </form>
        </Section>
      )}
    </Screen>
  )
}
