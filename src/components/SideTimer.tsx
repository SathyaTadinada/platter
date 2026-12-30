import { Minus, Pause, Play, Plus, X } from 'lucide-react'
import { useEffect, useReducer, useState, useSyncExternalStore } from 'react'
import {
  correctSide,
  parseSide,
  pauseSide,
  playSide,
  resumeSide,
  sideNow,
  sideStatus,
  stopSide,
  subscribeSide,
  type SideTimer as Timer,
} from '../lib/sideTimer'
import { buzz } from '../lib/haptics'
import { Haptic } from './Haptic'
import { Sheet } from './Sheet'
import { Button, IconButton, Segmented } from './ui'

const minutes = (seconds: number, about?: boolean) =>
  seconds < 30 ? 'less than a minute' : `${about ? 'about ' : ''}${Math.round(seconds / 60)} min`

const pillButton = 'relative ml-1 rounded-full p-1.5 text-stone-300 after:absolute after:-inset-1.5'

// The screen would turn off before a side is over. The browser lets go of it whenever Platter isn't showing,
// so it's asked for again on coming back.
function useScreenOn(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let done = false
    const ask = () => {
      if (document.visibilityState !== 'visible') return
      // turned down on low battery, which is fine
      navigator.wakeLock.request('screen').then(
        (l) => (done ? void l.release() : (lock = l)),
        () => {},
      )
    }
    ask()
    document.addEventListener('visibilitychange', ask)
    return () => {
      done = true
      document.removeEventListener('visibilitychange', ask)
      void lock?.release()
    }
  }, [on])
}

// What's left of the side that's on, and what to do when it's over. Tapping the time opens it to put it right,
// since it only knows when the play was logged.
export function SideTimer() {
  const timer = parseSide(useSyncExternalStore(subscribeSide, sideNow))
  const [open, setOpen] = useState(false)
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const running = Boolean(timer && !timer.paused)
  useEffect(() => {
    if (!running) return
    const t = setInterval(tick, 5000)
    return () => clearInterval(t)
  }, [running])

  const status = timer && sideStatus(timer)
  const gone = !status
  useEffect(() => {
    if (gone) setOpen(false)
  }, [gone])
  const over = Boolean(status && status.left <= 0)
  useEffect(() => {
    if (over) buzz('over')
  }, [over])
  useScreenOn(running && !over)
  if (!timer || !status) return null
  return (
    <div className="flex justify-center px-4">
      <div
        // said once it's over, not every minute
        role={over ? 'status' : 'timer'}
        className="pointer-events-auto flex items-center rounded-full bg-stone-900 pr-1.5 pl-4 text-xs font-medium text-stone-100 shadow-lg ring-1 ring-white/10 dark:bg-stone-800"
      >
        <button
          type="button"
          onClick={() => (over && status.next ? playSide(timer, timer.on + 1) : setOpen(true))}
          className={`relative py-2 tabular-nums after:absolute after:-inset-y-1.5 after:inset-x-0 ${over && status.next ? 'text-accent-400' : ''}`}
        >
          {!over
            ? `Side ${status.side} · ${minutes(status.left, status.about)} left`
            : status.next
              ? `Flip to side ${status.next}`
              : `Side ${status.side} is over`}
          <Haptic />
        </button>
        {over ? (
          <button type="button" aria-label="Stop the side timer" onClick={stopSide} className={pillButton}>
            <X size={14} />
          </button>
        ) : timer.paused ? (
          <button type="button" aria-label="Resume the side timer" onClick={() => resumeSide(timer)} className={pillButton}>
            <Play size={14} />
          </button>
        ) : (
          <button type="button" aria-label="Pause the side timer" onClick={() => pauseSide(timer)} className={pillButton}>
            <Pause size={14} />
          </button>
        )}
      </div>
      {open && <TimerSheet timer={timer} side={status.side} left={status.left} about={status.about} onClose={() => setOpen(false)} />}
    </div>
  )
}

function TimerSheet({
  timer,
  side,
  left,
  about,
  onClose,
}: {
  timer: Timer
  side: string
  left: number
  about?: boolean
  onClose: () => void
}) {
  return (
    <Sheet
      title="Side timer"
      width="md"
      onClose={onClose}
      bodyClassName="p-5"
      footer={
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={stopSide}>
            Stop timer
          </Button>
          <Button onClick={() => (timer.paused ? resumeSide(timer) : pauseSide(timer))} disabled={left <= 0}>
            {timer.paused ? <Play size={18} aria-hidden /> : <Pause size={18} aria-hidden />}
            {timer.paused ? 'Resume' : 'Pause'}
          </Button>
        </div>
      }
    >
      {timer.sides.length > 1 && (
        <Segmented
          label="Side"
          options={timer.sides.map((s) => ({ value: s.side, label: `Side ${s.side}` }))}
          value={side}
          onChange={(s) =>
            s !== side &&
            playSide(
              timer,
              timer.sides.findIndex((x) => x.side === s),
            )
          }
        />
      )}
      <div className="flex items-center justify-between py-6">
        <IconButton label="One minute less" onClick={() => correctSide(timer, -60)} disabled={left <= 0}>
          <Minus size={20} />
        </IconButton>
        <p className="text-2xl font-bold tracking-tight tabular-nums">{minutes(left, about).replace(/^./, (c) => c.toUpperCase())} left</p>
        <IconButton label="One minute more" onClick={() => correctSide(timer, 60)} disabled={left >= timer.sides[timer.on].seconds}>
          <Plus size={20} />
        </IconButton>
      </div>
      <Button variant="secondary" size="sm" className="w-full" onClick={() => playSide(timer, timer.on)}>
        Start side {side} over
      </Button>
    </Sheet>
  )
}
