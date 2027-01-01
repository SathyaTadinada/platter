import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { past } from './useStuckTabs'

const ROOM = 16 // px left above the list when it's scrolled back to

// A list cut short, with a button at its end that shows the rest. Closing it goes back to where the list
// starts, if that's out of view: the button was far below, and the page would stay down there.
// The ref goes on what should be seen again, title included.
export function useFold<T extends HTMLElement>(open = false) {
  const start = useRef<T>(null)
  const [all, setAll] = useState(open)

  function toggle() {
    flushSync(() => setAll(!all))
    const scroller = all && start.current && scrollerOf(start.current)
    if (!scroller) return
    const over = past(start.current!, scroller)
    if (over > 0) scroller.scrollTop -= over + ROOM
  }

  return { all, toggle, start }
}

function scrollerOf(el: HTMLElement): HTMLElement | null {
  let up = el.parentElement
  while (up && !/auto|scroll/.test(getComputedStyle(up).overflowY)) up = up.parentElement
  return up
}
