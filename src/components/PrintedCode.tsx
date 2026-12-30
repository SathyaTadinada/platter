import { Printer } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { whyNot, type CloudApi } from '../lib/cloudApi'
import { CODE_CARD, drawCodeCard } from '../lib/codeCard'
import { guestLink } from '../lib/guests'
import { ConfirmDialog } from './ConfirmDialog'
import { Sheet } from './Sheet'
import { ShareImage, useImage } from './ShareImage'
import { toast } from './Toaster'
import { Button, LoadError, Spinner } from './ui'

// The guest code that stays the same, to print and leave by the turntable
export function PrintedCode({ api, onClose }: { api: CloudApi; onClose: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [tries, setTries] = useState(0)
  const [replacing, setReplacing] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let gone = false
    setError(null)
    api.guestCode().then(
      (r) => !gone && setCode(r.code),
      (e: unknown) => !gone && setError(new Error(whyNot(e))),
    )
    return () => {
      gone = true
    }
  }, [api, tries])

  const draw = useMemo(() => {
    if (!code) return undefined
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent-700').trim() || '#b45309'
    return (canvas: HTMLCanvasElement) => drawCodeCard(canvas, guestLink(code), accent)
  }, [code])
  const image = useImage(draw, 'platter-record-requests')

  async function replace() {
    setBusy(true)
    try {
      setCode((await api.replaceGuestCode()).code)
      toast('Code replaced', { tone: 'success' })
    } catch (e) {
      toast(`Couldn’t replace the code. ${whyNot(e)}`, { tone: 'error' })
    } finally {
      setBusy(false)
      setReplacing(false)
    }
  }

  if (replacing) {
    return (
      <ConfirmDialog
        title="Replace the code?"
        action="Replace"
        busy={busy ? 'Replacing…' : null}
        onConfirm={replace}
        onCancel={() => setReplacing(false)}
      >
        Any you’ve printed or shared will stop working.
      </ConfirmDialog>
    )
  }
  return (
    <>
      <Sheet
        title="Printed code"
        width="md"
        onClose={onClose}
        bodyClassName="space-y-4 p-5 text-center"
        footer={
          <div className="flex flex-wrap gap-2">
            <Button className="flex-auto" disabled={!image} onClick={() => window.print()}>
              <Printer size={18} aria-hidden />
              Print
            </Button>
            <ShareImage image={image} quiet />
          </div>
        }
      >
        {error ? (
          <LoadError error={error} onRetry={() => setTries((n) => n + 1)} />
        ) : (
          <>
            <p className="text-sm text-stone-500">Only works while Record Requests is open</p>
            <div
              className="mx-auto grid w-full max-w-60 place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-stone-200"
              style={{ aspectRatio: `${CODE_CARD.width} / ${CODE_CARD.height}` }}
            >
              {image ? <img src={image.url} alt="QR code for guests to scan" className="size-full" /> : <Spinner />}
            </div>
            <Button variant="secondary" size="sm" disabled={!image} onClick={() => setReplacing(true)}>
              Replace code
            </Button>
          </>
        )}
      </Sheet>
      {/* what goes on paper, in place of the whole app (index.css) */}
      {image && createPortal(<img src={image.url} alt="" className="printout" />, document.body)}
    </>
  )
}
