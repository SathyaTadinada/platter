import { useEffect, useRef, useState } from 'react'
import { useSearch } from 'wouter'
import { authUrl, getSession, LastfmError } from '../api/lastfm'
import { Connected } from '../components/Connected'
import { Button, Notice, Screen, Section } from '../components/ui'
import { db, getSetting, setSetting } from '../db/db'
import { useKept } from '../db/kept'
import { replaceAddress } from '../lib/nav'
import { LASTFM_SETTING, type LastfmSettings } from '../lib/plays'

export function Lastfm() {
  const saved = useKept(LASTFM_SETTING, async () => (await getSetting<LastfmSettings>(LASTFM_SETTING)) ?? null, [])
  const token = new URLSearchParams(useSearch()).get('token')
  const [busy, setBusy] = useState(Boolean(token))
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  // back from Last.fm with a token to swap for a session
  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    getSession(token)
      .then(({ user, key }) => setSetting(LASTFM_SETTING, { session: key, user, enabled: true } satisfies LastfmSettings))
      .catch((e) => setError(e instanceof LastfmError ? 'Last.fm didn’t accept the sign-in. Try again.' : (e as Error).message))
      .finally(() => {
        setBusy(false)
        replaceAddress('/lastfm')
      })
  }, [token])

  const connect = () => {
    setBusy(true)
    location.assign(authUrl(`${location.origin}/lastfm`))
  }

  return (
    <Screen title="Last.fm" back="/settings">
      {saved === undefined ? null : saved && !busy ? (
        <Connected
          service="Last.fm"
          user={saved.user}
          href={`https://www.last.fm/user/${encodeURIComponent(saved.user)}`}
          enabled={saved.enabled}
          problem={
            saved.expired && (
              <>
                <Notice tone="error">{error ?? 'Last.fm disconnected Platter.'}</Notice>
                <Button className="w-full" onClick={connect}>
                  Connect again
                </Button>
              </>
            )
          }
          onChange={(on) => setSetting(LASTFM_SETTING, { ...saved, enabled: on })}
          onDisconnect={() => db.settings.delete(LASTFM_SETTING)}
        />
      ) : (
        <Section>
          <div className="space-y-3">
            <p className="text-sm text-stone-600 dark:text-stone-300">Send the plays you log to your Last.fm profile.</p>
            {error && <Notice tone="error">{error}</Notice>}
            <Button className="w-full" disabled={busy} onClick={connect}>
              {busy ? 'Connecting…' : 'Connect Last.fm'}
            </Button>
          </div>
        </Section>
      )}
    </Screen>
  )
}
