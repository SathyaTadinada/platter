import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { slideIn } from '../lib/motion'
import { direction, scroller } from '../lib/nav'

// Where a page's header goes (see Screen). Null outside a PageArea.
export const HeaderSlot = createContext<HTMLElement | null>(null)

// False for a page kept behind the one being shown
export const PageShown = createContext(true)

// The part of the app that scrolls, with the page's header over it rather than in it: iOS bounces
// everything inside a scrolling area at its ends, sticky headers too. behind: another page is over it, so it
// stays as it is, out of reach. over: it's the one on top.
export function PageArea({
  onScroll,
  className = '',
  behind = false,
  over = false,
  children,
}: {
  onScroll?: (top: number) => void
  className?: string
  behind?: boolean
  over?: boolean
  children: ReactNode
}) {
  const main = useRef<HTMLElement>(null)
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
    <div
      inert={behind}
      className={`isolate flex min-h-0 flex-1 flex-col overflow-x-clip ${over ? 'absolute inset-0 bg-stone-50 dark:bg-stone-950 print:static' : 'relative'} ${behind ? 'print:hidden' : 'print:block'}`}
    >
      {/* before the page, so Tab reaches it first */}
      <div ref={setSlot} className="absolute inset-x-0 top-0 z-10 print:hidden" />
      <main
        ref={main}
        onScroll={(e) => behind || onScroll?.(e.currentTarget.scrollTop)}
        className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size] ${className}`}
      >
        <PageShown value={!behind}>
          <HeaderSlot value={slot}>{children}</HeaderSlot>
        </PageShown>
      </main>
    </div>
  )
}

// Pages slide in when opened and back out with the Back button. Tabs switch at once, and phones
// already animate their own swipe back. This goes beside the pages, inside the same Suspense, so
// it waits for one that's still loading.
export function Slide() {
  const [path] = useLocation()
  const shown = useContext(PageShown)
  const drawn = useRef(false) // a page that was kept has been shown before
  useLayoutEffect(() => {
    if (!shown) return void (drawn.current = true)
    const main = scroller()
    const way = direction(path)
    if (main && way) return slideIn(main, way, drawn.current)
  }, [path, shown])
  return null
}
