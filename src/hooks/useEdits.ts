import { useRef } from 'react'

// For a list saved whole each time something in it is switched: a tap builds on the ones before it,
// even while they're still being saved
export function useEdits<T>(saved: T, save: (next: T) => Promise<unknown>) {
  const now = useRef(saved)
  now.current = saved
  const waiting = useRef(0)
  const next = useRef(saved)
  const last = useRef<Promise<unknown>>(Promise.resolve())
  if (!waiting.current) next.current = saved
  return async (change: (list: T) => T) => {
    next.current = change(next.current)
    waiting.current++
    try {
      const list = next.current
      // in turn, so an older list can't land last
      last.current = last.current.catch(() => {}).then(() => save(list))
      await last.current
    } catch (e) {
      if (waiting.current === 1) next.current = now.current
      throw e
    } finally {
      waiting.current--
    }
  }
}
