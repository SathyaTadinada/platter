import { useEffect } from 'react'
import { savedScroll, scroller } from '../lib/nav'

// Puts a page back where it was scrolled to when it's opened again, or at the top the first time
export function useSavedScroll(path: string) {
  useEffect(() => {
    const el = scroller()
    const target = savedScroll()
    if (!el || el.scrollTop === target) return
    el.scrollTo(0, 0)
    if (!target) return
    // the page may still be loading its content; keep trying for a moment
    const until = Date.now() + 1000
    // the browser would move the page along with whatever comes in above, like the room for its header
    el.style.overflowAnchor = 'none'
    let frame = 0
    const tick = () => {
      el.scrollTo(0, target)
      if (Math.abs(el.scrollTop - target) > 1 && Date.now() < until) frame = requestAnimationFrame(tick)
    }
    tick()
    const settled = setTimeout(() => (el.style.overflowAnchor = ''), 1000)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(settled)
      el.style.overflowAnchor = ''
    }
  }, [path])
}
