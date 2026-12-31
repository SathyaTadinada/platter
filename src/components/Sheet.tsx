import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { leaveCopy } from '../lib/motion'
import { dimStatusBar, resetStatusBar } from '../lib/statusBar'
import { IconButton } from './ui'

const widths = { md: 'sm:max-w-md', lg: 'sm:max-w-lg', xl: 'sm:max-w-xl', '3xl': 'sm:max-w-3xl' }
// "page" is the app's own background, so cards inside stand out from it
const backgrounds = { plain: 'bg-white dark:bg-stone-900', page: 'bg-stone-50 dark:bg-stone-950' }

// The dialog itself fills the screen, unseen, and the panel in it is what shows and moves
// (see lib/statusBar.ts for why). A tap beside the panel lands on the dialog.
// Takes taps itself, since the side timer's opens from a layer that lets them through.
// clip, not hidden: Chrome scrolls a hidden one to what gets focus, and a sheet that's still below the screen
// was thrown up past its place and fell back.
export const modal =
  'pointer-events-auto m-0 h-full max-h-none w-full max-w-none overflow-clip bg-transparent p-0 open:flex focus:outline-none'

// Opens a dialog as a modal and puts focus back on whatever opened it once it's gone.
// Dialogs here close by unmounting, which skips the browser's own focus restore.
export function useModal(ref: RefObject<HTMLDialogElement | null>, focusSelf = true) {
  const opener = useRef<Element | null>(null)
  useLayoutEffect(() => {
    const d = ref.current
    return () => {
      if (!d) return
      // read while it's still in the page; a copy starts out scrolled to the top
      const scrolls = [...d.querySelectorAll('*')].flatMap((el, i): [number, number][] => (el.scrollTop ? [[i, el.scrollTop]] : []))
      // still in the page a moment later means a dev-mode remount, not a close
      queueMicrotask(() => {
        if (d.isConnected) return
        leaveCopy(d, scrolls, resetStatusBar())
      })
    }
  }, [])
  useEffect(() => {
    const d = ref.current
    if (d && !d.open) {
      opener.current ??= document.activeElement
      dimStatusBar(d)
      d.showModal()
      // now and then Chrome gives one inside <main> (a size container) no size, so it's open but can't be seen.
      // Laying it out again does.
      if (!d.offsetWidth) {
        d.style.display = 'none'
        void d.offsetWidth
        d.style.display = ''
      }
      // otherwise the browser focuses the first control, which opens selects on some phones
      if (focusSelf) d.focus()
    }
    return () => {
      // still in the page means a dev-mode remount, not a close
      if (d?.isConnected) return
      const to = opener.current
      const lost = !document.activeElement || document.activeElement === document.body
      if (lost && to instanceof HTMLElement && to.isConnected) to.focus()
    }
  }, [])
}

// On phones a sheet can be pulled down by its title bar to close it
function usePullDown(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  const drag = useRef<{ id: number; from: number; at: number; by: number } | null>(null)
  const settle = () => {
    const d = ref.current
    if (!d?.style.transform) return
    d.style.transition = 'transform 200ms ease-out'
    d.style.transform = ''
  }
  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      if (!e.isPrimary || e.button || matchMedia('(min-width: 40rem)').matches) return
      if ((e.target as Element).closest('button, a, input')) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, from: e.clientY, at: e.timeStamp, by: 0 }
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const g = drag.current
      if (!g || g.id !== e.pointerId || !ref.current) return
      g.by = Math.max(0, e.clientY - g.from)
      ref.current.style.transition = 'none'
      ref.current.style.transform = g.by ? `translateY(${g.by}px)` : ''
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      const g = drag.current
      drag.current = null
      if (!g || g.id !== e.pointerId) return
      const flicked = g.by > 24 && g.by / (e.timeStamp - g.at) > 0.5
      if (g.by < 120 && !flicked) return settle()
      onClose()
      // back up if it stayed open
      requestAnimationFrame(() => ref.current?.isConnected && settle())
    },
    onPointerCancel() {
      drag.current = null
      settle()
    },
  }
}

// A modal that slides up from the bottom on phones and sits in the middle on bigger
// screens: title bar with a close button, a scrolling body, and an optional footer.
export function Sheet({
  title,
  before,
  onClose,
  footer,
  width = 'lg',
  background = 'plain',
  bodyClassName = '',
  onKeyDown,
  children,
}: {
  title: ReactNode
  before?: ReactNode // e.g. a back arrow left of the title
  onClose: () => void
  footer?: ReactNode
  width?: keyof typeof widths
  background?: keyof typeof backgrounds
  bodyClassName?: string
  onKeyDown?: (e: KeyboardEvent<HTMLDialogElement>) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useModal(ref)
  const panel = useRef<HTMLDivElement>(null)
  const pull = usePullDown(panel, onClose)

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      onKeyDown={onKeyDown}
      aria-labelledby={titleId}
      className={modal}
    >
      <div
        ref={panel}
        className={`panel sheet mt-auto flex max-h-[90dvh] w-full flex-col overflow-auto overscroll-contain rounded-t-3xl text-stone-900 sm:m-auto sm:rounded-3xl dark:text-stone-100 ${backgrounds[background]} ${widths[width]}`}
      >
        <div {...pull} className="flex items-center gap-1 border-b border-stone-200 px-5 py-3 max-sm:touch-none dark:border-stone-800">
          {before}
          <h2 id={titleId} className="min-w-0 flex-1 text-lg font-bold">
            {title}
          </h2>
          <IconButton label="Close" className="-mr-2 shrink-0" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>
        <div className={`min-h-0 flex-auto overflow-y-auto overscroll-contain ${bodyClassName}`}>{children}</div>
        {footer && (
          <div className="border-t border-stone-200 px-5 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] dark:border-stone-800">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  )
}
