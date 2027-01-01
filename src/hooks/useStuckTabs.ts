import { useCallback, useEffect, useState } from 'react'
import { glide } from '../lib/nav'

// They pin this far up under the header, over its line
const OVERLAP = 1

// Tabs partway down a page that pin under its header. The start marker goes right before them:
// they're pinned once it has gone behind the header.
export function useStuckTabs() {
  const [marker, setMarker] = useState<HTMLElement | null>(null)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    const scroller = marker?.closest('main')
    if (!marker || !scroller) return
    const check = () => setStuck(past(marker, scroller) >= OVERLAP)
    check()
    scroller.addEventListener('scroll', check, { passive: true })
    return () => scroller.removeEventListener('scroll', check)
  }, [marker])

  // back to where they pin, if the page is further down than that. Says whether it was.
  const toStart = useCallback(
    (smooth = false) => {
      const scroller = marker?.closest('main')
      if (!marker || !scroller) return false
      const over = past(marker, scroller)
      // a pixel past it, so rounding can't leave the header's line showing
      const top = Math.ceil(scroller.scrollTop - over + OVERLAP + 1)
      const further = scroller.scrollTop - top > 1
      if (over >= OVERLAP) scroller.scrollTo({ top, behavior: smooth ? glide() : 'auto' })
      return further
    },
    [marker],
  )

  return { start: setMarker, stuck, toStart }
}

// How far the marker is above the bottom of the header
export function past(marker: HTMLElement, scroller: HTMLElement) {
  // beside the scrolling area, not in it (see PageArea)
  const header = scroller.parentElement?.querySelector('header')
  const bottom = header ? header.getBoundingClientRect().bottom : scroller.getBoundingClientRect().top
  return bottom - marker.getBoundingClientRect().top
}
