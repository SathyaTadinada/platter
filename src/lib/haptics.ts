import { prefListeners, readPref, removePref, writePref } from './prefs'

// Taps you can feel, on phones. Android can vibrate whenever it's asked. An iPhone only gives the tick of its
// own switch, and only for a finger on it (since iOS 26.5, not for a script), so there it takes a hidden one
// over the button: see components/Haptic.tsx. Nothing on computers: Safari only ticks a trackpad for a switch
// that's dragged. Each phone gets all it can do, so Android also buzzes for things that aren't a tap.
const OFF = 'platter.haptics'

const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const vibrates = typeof navigator !== 'undefined' && 'vibrate' in navigator && touch()
export const ticks = !vibrates && typeof HTMLInputElement !== 'undefined' && 'switch' in HTMLInputElement.prototype && touch()
export const hasHaptics = vibrates || ticks

export const hapticsOn = () => hasHaptics && readPref(OFF) !== 'off'
export const setHaptics = (on: boolean) => (on ? removePref(OFF) : writePref(OFF, 'off'))

export function subscribeHaptics(fn: () => void) {
  const l = (key: string) => key === OFF && fn()
  prefListeners.add(l)
  return () => {
    prefListeners.delete(l)
  }
}

const PATTERNS = {
  tap: 15, // about as light as an iPhone's
  found: 40, // a barcode was read, while looking at the record and not the screen
  error: [30, 60, 30],
  over: [60, 90, 60], // the side that's on has ended
}

// Android only. On an iPhone it does nothing.
export function buzz(kind: keyof typeof PATTERNS) {
  if (vibrates && hapticsOn()) navigator.vibrate(PATTERNS[kind])
}
