import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { Card, wordsClass } from '../components/ui'
import { getSetting, setSetting } from '../db/db'
import { useSignedIn } from '../hooks/session'
import { useAsync } from '../hooks/useAsync'
import { askForFields } from '../hooks/useFields'
import { plural } from '../lib/format'

const DISMISSED = 'fieldNudgeDismissed'

// Small reminder when some custom fields aren't set up yet; it can be put away for good
export function FieldNudge({ className = '' }: { className?: string }) {
  const [dismissed, setDismissed] = useState(true)
  useEffect(() => {
    getSetting<boolean>(DISMISSED).then((d) => setDismissed(Boolean(d)))
  }, [])
  const { client, username } = useSignedIn()
  const { data: missing } = useAsync(
    async () => (await askForFields(client, username)).filter((m) => m.source === 'none' && !m.spec.optional).length,
    [client, username],
  )

  if (!missing || dismissed) return null
  return (
    <Card className={`flex items-center justify-between gap-3 py-3 ${className}`}>
      <p className="text-sm">{plural(missing, 'collection field')} not set up</p>
      <span className="flex shrink-0 items-center gap-4">
        <Link href="/setup" className={`${wordsClass} text-sm font-semibold underline`}>
          Set up
        </Link>
        <button
          type="button"
          aria-label="Not now"
          onClick={() => {
            setDismissed(true)
            setSetting(DISMISSED, true)
          }}
          className="relative rounded-full p-1.5 text-stone-500 after:absolute after:-inset-2 hover:bg-stone-100 dark:hover:bg-stone-800"
        >
          <X size={16} />
        </button>
      </span>
    </Card>
  )
}
