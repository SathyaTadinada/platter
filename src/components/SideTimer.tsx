import { X } from 'lucide-react'
import { useEffect, useReducer, useSyncExternalStore } from 'react'
import { flip, parseSide, sideNow, sideStatus, stopSide, subscribeSide } from '../lib/sideTimer'

// What's left of the side that's on, and what to do when it's over
export function SideTimer() {
  const timer = parseSide(useSyncExternalStore(subscribeSide, sideNow))
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const running = Boolean(timer)
  useEffect(() => {
    if (!running) return
    const t = setInterval(tick, 5000)
    return () => clearInterval(t)
  }, [running])

  const status = timer && sideStatus(timer)
  if (!timer || !status) return null
  const minutes = Math.round(status.left / 60)
  return (
    <div className="flex justify-center px-4">
      <div
        // said once it's over, not every minute
        role={status.left > 0 ? 'timer' : 'status'}
        className="pointer-events-auto flex items-center rounded-full bg-stone-900 pr-1.5 pl-4 text-xs font-medium text-stone-100 shadow-lg ring-1 ring-white/10 dark:bg-stone-800"
      >
        {status.left > 0 ? (
          <p className="py-2 tabular-nums">
            Side {status.side} · {minutes < 1 ? 'less than a minute' : `${minutes} min`} left
          </p>
        ) : status.next ? (
          <button type="button" onClick={() => flip(timer)} className="relative py-2 text-accent-400 after:absolute after:-inset-y-1.5">
            Flip to side {status.next}
          </button>
        ) : (
          <p className="py-2">Side {status.side} is over</p>
        )}
        <button
          type="button"
          aria-label="Stop the side timer"
          onClick={stopSide}
          className="relative ml-1 rounded-full p-1.5 text-stone-400 after:absolute after:-inset-1.5"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
