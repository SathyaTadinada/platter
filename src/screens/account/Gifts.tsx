import { Eye, Gift, X } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Sheet } from '../../components/Sheet'
import { RecordRow } from '../../components/stats'
import { Button, Empty, IconButton, Row, Spinner, Switch } from '../../components/ui'
import { db, type WantItem } from '../../db/db'
import { useCloud } from '../../hooks/cloud'

type Step = 'ask' | 'show' | 'clear'

// Whether visitors can reserve what's on your wantlist, and a way to see what they have. Nothing here says
// whether there's anything to see until you've said yes to spoiling it.
export function GiftRows({ onError }: { onError: (e: unknown) => void }) {
  const cloud = useCloud()
  const [step, setStep] = useState<Step | null>(null)
  const [one, setOne] = useState<WantItem | null>(null) // which to clear, when it's not all of them
  const [found, setFound] = useState<WantItem[] | null>(null)

  const close = () => {
    setStep(null)
    setFound(null)
  }
  const fail = (e: unknown) => {
    close()
    onError(e)
  }
  async function show() {
    setStep('show')
    try {
      const { releases } = await cloud.api!.reservedGifts()
      setFound((await db.wants.bulkGet(releases)).filter((w) => w !== undefined))
    } catch (e) {
      fail(e)
    }
  }

  async function clear() {
    if (!one) close()
    else {
      setFound((f) => f && f.filter((w) => w !== one))
      setStep('show')
    }
    await cloud.api!.clearGifts(one?.releaseId).catch(fail)
  }

  return (
    <>
      <Row
        icon={<Gift size={20} />}
        label="Gift reservations"
        trailing={<Switch label="Gift reservations" checked={cloud.gifts} onChange={(on) => cloud.setGifts(on).catch(onError)} />}
      />
      {cloud.gifts && <Row icon={<Eye size={20} />} label="See what’s reserved" onClick={() => setStep('ask')} />}
      {step === 'ask' && (
        <ConfirmDialog title="See what’s reserved?" action="Show me" plain onConfirm={show} onCancel={close}>
          This could spoil a surprise.
        </ConfirmDialog>
      )}
      {step === 'show' && (
        <Sheet
          title="Reserved"
          onClose={close}
          footer={
            found?.length ? (
              <Button variant="destructive" className="w-full" onClick={() => (setOne(null), setStep('clear'))}>
                Clear reservations
              </Button>
            ) : undefined
          }
        >
          {!found ? (
            <Spinner />
          ) : !found.length ? (
            <Empty icon={Gift} title="Nothing reserved" />
          ) : (
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">
              {found.map((w) => (
                <li key={w.releaseId} className="flex items-center pr-2">
                  <div className="min-w-0 flex-1">
                    <RecordRow
                      item={{
                        instanceId: 0,
                        cover: undefined,
                        thumb: w.thumb,
                        title: w.title ?? `Release ${w.releaseId}`,
                        artist: w.artist ?? '',
                      }}
                      href={`/release/${w.releaseId}`}
                      detail={w.artist}
                    />
                  </div>
                  <IconButton label={`Clear the reservation for ${w.title ?? 'this record'}`} onClick={() => (setOne(w), setStep('clear'))}>
                    <X size={20} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
      {step === 'clear' && (
        <ConfirmDialog
          title={one ? `Clear the reservation for ${one.title ?? 'this record'}?` : 'Clear reservations?'}
          action="Clear"
          onConfirm={clear}
          onCancel={() => setStep('show')}
        >
          {one ? 'Someone else can reserve it then. Whoever has it now won’t be told.' : 'Whoever made them won’t be told.'}
        </ConfirmDialog>
      )}
    </>
  )
}
