import { useSyncExternalStore } from 'react'
import { buzz, hapticsOn, subscribeHaptics, ticks } from '../lib/haptics'

// The button's click has already gone up from the label, so the switch's own stays here, or it'd count twice
const quiet = (el: HTMLInputElement | null) => {
  if (!el) return
  el.setAttribute('switch', '')
  const stop = (e: Event) => e.stopPropagation()
  el.addEventListener('click', stop)
  return () => el.removeEventListener('click', stop)
}

// Goes inside a button (which has to be relative) for a tick when it's tapped
export function Haptic() {
  const on = useSyncExternalStore(subscribeHaptics, hapticsOn)
  if (!on) return null
  return (
    <label aria-hidden className="haptic absolute inset-x-0 -inset-y-1 z-10" onClick={() => buzz('tap')}>
      {ticks && <input ref={quiet} type="checkbox" tabIndex={-1} className="invisible absolute size-px" />}
    </label>
  )
}
