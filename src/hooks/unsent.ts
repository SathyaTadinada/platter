import { useCallback, useEffect, useRef } from 'react'
import { toast } from '../components/Toaster'
import type { Unsent } from '../db/db'
import { nudge } from '../lib/cloud'
import { sendUnsent, setSender } from '../lib/unsent'
import { RETRY_AFTER, useOnReturn } from './onReturn'
import { useSession } from './session'

function whatFailed(change: Unsent, title = 'this record') {
  if (change.kind === 'want') return change.value ? `add ${title} to your wantlist` : `take ${title} off your wantlist`
  return change.plays?.length ? `log your play of ${title}` : `save your change to ${title}`
}

// Sends changes to Discogs as they're made, and whatever was left on opening Platter, coming back to it,
// or getting back online. still: whether the account they belong to is still signed in.
export function useSendUnsent(still: (username: string) => boolean) {
  const { client, session } = useSession()
  const username = session?.username
  const ready = Boolean(client && username && !session?.expired)
  const failures = useRef(0)
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    if (!ready || !client || !username) return
    setSender({
      client,
      username,
      still: () => still(username),
      refused: (change, title, message) => toast(`Couldn’t ${whatFailed(change, title)}. ${message}`, { tone: 'error' }),
      done: (left) => {
        clearTimeout(retry.current)
        if (!left) {
          failures.current = 0
          nudge() // plays wait for their count before going to your other devices
          return
        }
        // said once, not after every try. A dropped sign-in has its own bar.
        if (!failures.current && session?.kind !== 'demo')
          toast('Discogs can’t be reached right now. Your changes are saved here and will go out later.')
        const wait = RETRY_AFTER[Math.min(failures.current++, RETRY_AFTER.length - 1)]
        retry.current = setTimeout(() => document.visibilityState === 'visible' && void sendUnsent(), wait)
      },
    })
    return () => setSender(null)
  }, [ready, client, username, still, session?.kind])

  const send = useCallback(() => void sendUnsent(), [client])
  const stop = useCallback(() => clearTimeout(retry.current), [])
  useOnReturn(ready ? send : undefined, stop)
}
