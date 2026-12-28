import { useState } from 'react'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { personError } from '../../components/PersonRow'
import { toast } from '../../components/Toaster'
import { useCloud } from '../../hooks/cloud'
import { useHousehold } from '../../hooks/household'
import type { ProfileHead } from '../../lib/cloudApi'

// Following and blocking someone from their profile. dialogs: what it asks first, for the page to show
export function useFollow(head: ProfileHead | null, { onChange, onBlocked }: { onChange: () => Promise<void>; onBlocked: () => void }) {
  const { api } = useCloud()
  const { others, refresh } = useHousehold()
  const [asking, setAsking] = useState<'unfollow' | 'block' | null>(null)
  const name = head?.username ?? ''
  const state = head?.relation?.following ?? 'none'

  async function attempt(task: () => Promise<unknown>) {
    setAsking(null)
    try {
      await task()
    } catch (e) {
      toast(personError(e), { tone: 'error' })
    }
  }
  const unfollow = () => attempt(() => api!.unfollow(name).then(onChange))
  const follow = () => attempt(() => api!.follow(name).then(onChange))
  const block = () =>
    attempt(async () => {
      await api!.block(name)
      refresh().catch(() => {})
      onBlocked()
    })

  return {
    state,
    toggle: () => {
      if (state === 'accepted') setAsking('unfollow')
      else void (state === 'pending' ? unfollow() : follow())
    },
    askToBlock: () => setAsking('block'),
    dialogs: (
      <>
        {asking === 'unfollow' && (
          <ConfirmDialog title={`Unfollow ${name}?`} action="Unfollow" onConfirm={unfollow} onCancel={() => setAsking(null)} />
        )}
        {asking === 'block' && (
          <ConfirmDialog title={`Block ${name}?`} action="Block" onConfirm={block} onCancel={() => setAsking(null)}>
            They’ll stop following you and can’t follow you again.
            {others.some((m) => m.username === name.toLowerCase()) && ' You’ll also leave the household you share.'}
          </ConfirmDialog>
        )}
      </>
    ),
  }
}
