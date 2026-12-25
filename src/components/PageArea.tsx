import { createContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useLocation } from 'wouter'
import { slideIn } from '../lib/motion'
import { direction } from '../lib/nav'

// Where a page's header goes (see Screen). Null outside a PageArea.
export const HeaderSlot = createContext<HTMLElement | null>(null)

// The part of the app that scrolls, with the page's header over it rather than in it: iOS bounces
// everything inside a scrolling area at its ends, sticky headers too.
export function PageArea({
  scroller,
  onScroll,
  className = '',
  children,
}: {
  scroller?: RefObject<HTMLElement | null>
  onScroll?: (top: number) => void
  className?: string
  children: ReactNode
}) {
  const own = useRef<HTMLElement>(null)
  const main = scroller ?? own
  const [slot, setSlot] = useState<HTMLElement | null>(null)

  // stops short of a scroll bar that takes up room
  useLayoutEffect(() => {
    const el = main.current
    if (!el || !slot) return
    const fit = () => (slot.style.right = `${el.offsetWidth - el.clientWidth}px`)
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(el)
    return () => watch.disconnect()
  }, [slot])

  return (
    // clipped at the sides, so a page sliding in from the left doesn't pass over the sidebar
    <div className="relative flex min-h-0 flex-1 flex-col overflow-x-clip print:block">
      {/* before the page, so Tab reaches it first */}
      <div ref={setSlot} className="absolute inset-x-0 top-0 z-10 print:hidden" />
      <main
        ref={main}
        onScroll={(e) => onScroll?.(e.currentTarget.scrollTop)}
        className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size] ${className}`}
      >
        <HeaderSlot value={slot}>{children}</HeaderSlot>
      </main>
    </div>
  )
}

// Pages slide in when opened and back out with the Back button. Tabs switch at once, and phones
// already animate their own swipe back. This goes beside the pages, inside the same Suspense, so
// it waits for one that's still loading.
export function Slide() {
  const [path] = useLocation()
  useLayoutEffect(() => {
    const main = document.querySelector('main')
    const way = direction(path)
    if (main && way) return slideIn(main, way)
  }, [path])
  return null
}
