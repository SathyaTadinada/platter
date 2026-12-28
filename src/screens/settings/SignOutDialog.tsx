import { Check, Download } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button, Notice } from '../../components/ui'
import { db } from '../../db/db'
import { useCloud } from '../../hooks/cloud'
import { useSignOut } from '../../hooks/signOut'
import { sendUnsent } from '../../lib/unsent'

// how long signing out waits for changes to reach Discogs
const SEND_WAIT = 15_000

// onlyHere: there's something in this browser that's nowhere else, so it offers a backup
export function SignOutDialog({
  onlyHere,
  onBackUp,
  onCancel,
}: {
  onlyHere: boolean
  onBackUp: () => Promise<void>
  onCancel: () => void
}) {
  const cloud = useCloud()
  const signOut = useSignOut()
  const [busy, setBusy] = useState<string | null>(null)
  // the latest changes couldn't be sent, and signing out would lose them
  const [unsent, setUnsent] = useState(false)
  const [everything, setEverything] = useState(false)
  const [backedUp, setBackedUp] = useState(false)

  // Whether everything that's only here has gone where it belongs: changes to Discogs, and with sync on,
  // the rest to Platter's server, which this device then leaves
  async function send() {
    if (await db.unsent.count()) {
      setBusy('Saving…')
      const sent = await Promise.race([sendUnsent(), new Promise((r) => setTimeout(r, SEND_WAIT, false))])
      if (!sent) return false
    }
    if (cloud.enabled) {
      setBusy('Syncing…')
      try {
        await cloud.beforeSignOut()
      } catch {
        return false
      }
    }
    return true
  }

  async function confirm() {
    if (unsent) {
      // told already, and signing out anyway
      if (cloud.enabled) {
        setBusy('Syncing…')
        await cloud.beforeSignOut().catch(cloud.leave)
      }
    } else if (!(await send())) {
      setUnsent(true)
      setBusy(null)
      return
    }
    await signOut({ everything })
  }

  return (
    <ConfirmDialog title="Sign out?" action={unsent ? 'Sign out anyway' : 'Sign out'} busy={busy} onConfirm={confirm} onCancel={onCancel}>
      <div className="space-y-4">
        <p>
          {cloud.enabled
            ? 'This clears Platter’s data from this browser. Your synced data stays in your Platter account.'
            : 'This deletes your plays and other Platter data from this browser. Your Discogs collection stays the same.'}
        </p>
        {unsent && <Notice tone="error">Your latest changes couldn’t be sent. If you sign out now, you’ll lose them.</Notice>}
        {onlyHere && (
          <Button
            variant="secondary"
            className="min-h-10 w-full text-sm"
            disabled={backedUp}
            onClick={async () => {
              await onBackUp()
              setBackedUp(true)
            }}
          >
            {backedUp ? <Check size={16} aria-hidden /> : <Download size={16} aria-hidden />}
            {backedUp ? 'Backed up' : 'Back up first'}
          </Button>
        )}
        <label className="flex cursor-pointer items-start gap-2.5 text-stone-700 dark:text-stone-300">
          <input type="checkbox" checked={everything} onChange={(e) => setEverything(e.target.checked)} className="mt-0.5" />
          Delete everything, including album years and preferences
        </label>
      </div>
    </ConfirmDialog>
  )
}
