import { useCallback, useEffect, useRef } from 'react'
import { useOnReturn } from './onReturn'

// Asks right away, on coming back, and every so often while the page is on screen. every: null for only
// when coming back.
export function usePolling(ask: (() => Promise<unknown>) | undefined, every: number | null) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wait = useRef(every)
  const turn = useRef(0) // the newest run is the one that carries on
  const run = useCallback(async () => {
    const mine = ++turn.current
    clearTimeout(timer.current)
    if (!ask) return
    if (document.visibilityState === 'visible') await ask()
    if (mine === turn.current && wait.current) timer.current = setTimeout(run, wait.current)
  }, [ask])
  const stop = useCallback(() => {
    turn.current++
    clearTimeout(timer.current)
  }, [])
  useOnReturn(ask && run, stop)

  // a change in how often counts from now
  useEffect(() => {
    if (wait.current === every) return
    wait.current = every
    clearTimeout(timer.current)
    if (every) timer.current = setTimeout(run, every)
  }, [every, run])
}
