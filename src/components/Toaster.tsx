import { CircleCheck, TriangleAlert, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { buzz } from '../lib/haptics'
import { still } from '../lib/motion'

type Toast = {
  id: number
  message: string
  tone: 'info' | 'error' | 'success'
  action?: { label: string; onClick: () => void }
  leaving?: boolean // fading out
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

// Each toast's countdown, paused while the pointer or focus is on it
type Timer = { left: number; started: number; handle?: ReturnType<typeof setTimeout>; hover: boolean; focus: boolean }
const timers = new Map<number, Timer>()

function start(id: number) {
  const t = timers.get(id)
  if (!t || t.hover || t.focus) return
  t.started = Date.now()
  t.handle = setTimeout(() => dismiss(id), t.left)
}

function hold(id: number, why: 'hover' | 'focus', on: boolean) {
  const t = timers.get(id)
  if (!t || t[why] === on) return
  const wasHeld = t.hover || t.focus
  t[why] = on
  if (on && !wasHeld) {
    clearTimeout(t.handle)
    t.left -= Date.now() - t.started
  } else if (!on) start(id)
}

function remove(id: number) {
  clearTimeout(timers.get(id)?.handle)
  timers.delete(id)
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

function dismiss(id: number) {
  if (still()) return remove(id)
  clearTimeout(timers.get(id)?.handle)
  timers.delete(id)
  toasts = toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t))
  emit()
  setTimeout(() => remove(id), 150)
}

// Shows a short message at the bottom of the screen. The same message isn't
// stacked twice; showing it again just restarts its timer.
export function toast(message: string, opts: { tone?: Toast['tone']; action?: Toast['action'] } = {}) {
  const tone = opts.tone ?? 'info'
  for (const old of toasts) if (old.message === message) remove(old.id)
  const t: Toast = { id: nextId++, message, tone, action: opts.action }
  for (const old of toasts.slice(0, -2)) remove(old.id)
  toasts = [...toasts, t]
  if (tone === 'error') buzz('error')
  emit()
  // longer when there's something to read or tap
  timers.set(t.id, { left: tone === 'error' || t.action ? 10_000 : 5_000, started: 0, hover: false, focus: false })
  start(t.id)
}

// Copies something and says so
export async function copyText(text: string, done = 'Copied') {
  try {
    await navigator.clipboard.writeText(text)
    toast(done, { tone: 'success' })
  } catch {
    toast('Couldn’t copy that', { tone: 'error' })
  }
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => toasts)
  if (!list.length) return null
  return (
    <div className="pointer-events-none flex flex-col items-center gap-2 px-4" aria-live="polite">
      {list.map((t) => (
        <div
          key={t.id}
          inert={t.leaving}
          role={t.tone === 'error' ? 'alert' : 'status'}
          onPointerEnter={() => hold(t.id, 'hover', true)}
          onPointerLeave={() => hold(t.id, 'hover', false)}
          onFocus={() => hold(t.id, 'focus', true)}
          onBlur={(e) => hold(t.id, 'focus', e.currentTarget.contains(e.relatedTarget))}
          className={`pointer-events-auto flex w-full max-w-md animate-toast items-center gap-3 rounded-2xl bg-stone-900 py-2.5 pr-2 pl-4 text-sm text-stone-100 shadow-lg ring-1 ring-white/10 transition duration-150 dark:bg-stone-800 ${t.leaving ? 'translate-y-2 opacity-0' : ''}`}
        >
          {t.tone === 'error' ? (
            <TriangleAlert size={18} className="shrink-0 text-amber-400" aria-hidden />
          ) : t.tone === 'success' ? (
            <CircleCheck size={18} className="shrink-0 text-emerald-400" aria-hidden />
          ) : null}
          <p className="min-w-0 flex-1">{t.message}</p>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action!.onClick()
                dismiss(t.id)
              }}
              className="relative shrink-0 rounded-lg px-2 py-1 font-semibold text-accent-400 after:absolute after:inset-x-0 after:-inset-y-2"
            >
              {t.action.label}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismiss(t.id)}
            className="relative shrink-0 rounded-lg p-1 text-stone-400 after:absolute after:-inset-2.5"
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  )
}
