import { useSyncExternalStore } from 'react'

// A number that goes up when something kept here is out of date, so whatever uses it asks again
export function createVersion() {
  let version = 0
  const listeners = new Set<() => void>()
  const subscribe = (l: () => void) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }
  return {
    bump() {
      version++
      listeners.forEach((l) => l())
    },
    useVersion: () => useSyncExternalStore(subscribe, () => version),
  }
}
