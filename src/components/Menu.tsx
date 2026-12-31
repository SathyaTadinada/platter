import { Check, ChevronDown, MoreHorizontal } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

// note: small gray text at the end, with room after it for the tick so they all line up
// checkedMark: shown on the checked item in place of the tick, e.g. which way a sort runs
export type MenuItem = {
  label: string
  icon?: ReactNode
  onSelect: () => void
  disabled?: boolean
  checked?: boolean
  note?: ReactNode
  checkedMark?: ReactNode
  danger?: boolean
}

// For a menu's own button: points down, and up while the menu is open
export const MenuArrow = ({ className = '' }: { className?: string }) => (
  <ChevronDown size={16} aria-hidden className={`transition-transform group-aria-expanded/menu:rotate-180 ${className}`} />
)

// Small dropdown, behind a "more" button unless given its own. Arrow keys move through it;
// it closes on Escape, an outside click, or focus moving elsewhere.
export function Menu({
  label,
  current,
  items,
  button,
  buttonClassName = 'relative rounded-full p-2 after:absolute after:-inset-1 text-stone-700 hover:bg-stone-900/8 active:bg-stone-900/8 dark:text-stone-300 dark:hover:bg-white/10 dark:active:bg-white/10',
  align = 'right',
  className = '',
  short = false,
}: {
  label: string
  current?: string // what the button shows, when that's the choice made: read out after the label
  items: MenuItem[]
  button?: ReactNode
  buttonClassName?: string
  align?: 'left' | 'right'
  className?: string
  // a short scrolling list placed over everything, for a long menu inside a sheet, which would otherwise
  // be cut off by the sheet's edge. It opens upward when there isn't room below and closes on scroll.
  short?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<CSSProperties>()
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  // opened with a click or tap, nothing is highlighted until the arrow keys are used; from the keyboard,
  // the first item is
  const byPointer = useRef(false)
  const menuItems = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role^=menuitem]:not(:disabled)') ?? [])]

  // in the browser's top layer, where the page's scrolling area can't shift it or a header cover it
  useLayoutEffect(() => {
    if (open && short) panel.current?.showPopover?.()
  }, [open, short])

  // a button near the edge of a phone would open its menu past it
  useLayoutEffect(() => {
    if (!panel.current) return
    const { left, right } = panel.current.getBoundingClientRect()
    const over = align === 'left' ? right - (document.documentElement.clientWidth - 8) : 8 - left
    if (over > 0) panel.current.style[align === 'left' ? 'marginLeft' : 'marginRight'] = `${-over}px`
  }, [open, align])

  useEffect(() => {
    if (!open) return
    if (byPointer.current) panel.current?.focus()
    else menuItems()[0]?.focus()
    byPointer.current = false
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    const onScroll = (e: Event) => !ref.current?.contains(e.target as Node) && setOpen(false)
    if (short) document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  function toggle() {
    if (!open && short && trigger.current) {
      const r = trigger.current.getBoundingClientRect()
      const below = innerHeight - r.bottom - 12
      const up = below < 160 && r.top > below
      const side = align === 'right' ? { right: innerWidth - r.right, left: 'auto' } : { left: r.left, right: 'auto' }
      setPlace({
        position: 'fixed',
        ...side,
        ...(up ? { bottom: innerHeight - r.top + 4, top: 'auto' } : { top: r.bottom + 4, bottom: 'auto' }),
        maxHeight: Math.min(240, up ? r.top - 12 : below),
      })
    }
    if (open) {
      byPointer.current = false
      trigger.current?.focus()
    }
    setOpen(!open)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return
    const list = menuItems()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const to = ({ ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: list.length - 1 } as Record<string, number>)[e.key]
    if (e.key === 'Escape') {
      setOpen(false)
      trigger.current?.focus()
    } else if (to !== undefined && list.length) {
      list[(to + list.length) % list.length].focus()
    } else return
    e.preventDefault()
  }

  return (
    <div
      ref={ref}
      onKeyDown={onKeyDown}
      // tabbing out closes it. No relatedTarget is usually a click inside, since Safari doesn't focus buttons.
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      className={`relative ${className}`}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={current ? `${label} ${current}` : label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={() => (byPointer.current = true)}
        // Safari would move focus to the sheet it's in, which closes the menu just before the click opens it again
        onMouseDown={(e) => open && e.preventDefault()}
        onClick={toggle}
        className={`group/menu ${buttonClassName}`}
      >
        {button ?? <MoreHorizontal size={20} />}
      </button>
      {open && (
        <div
          ref={panel}
          role="menu"
          popover={short ? 'manual' : undefined}
          aria-label={label}
          tabIndex={-1}
          style={short ? place : undefined}
          className={`z-30 min-w-56 overflow-y-auto overscroll-contain ${short ? '' : `absolute top-full mt-1 max-h-[70dvh] ${align === 'right' ? 'right-0' : 'left-0'}`} rounded-xl bg-white py-1 text-stone-900 shadow-xl focus:outline-none ring-1 ring-stone-200 dark:text-stone-100 dark:bg-stone-900 dark:ring-stone-700`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={item.checked}
              tabIndex={-1}
              disabled={item.disabled}
              onClick={() => {
                // gone before anything opens: Chrome gave a dialog no size when a floating menu left with it
                flushSync(() => setOpen(false))
                trigger.current?.focus()
                item.onSelect()
              }}
              className={`flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-stone-100 focus-visible:bg-stone-100 disabled:opacity-40 dark:hover:bg-stone-800 dark:focus-visible:bg-stone-800 ${item.danger ? 'text-red-600 dark:text-red-400' : ''}`}
            >
              {item.icon && <span className={item.danger ? '' : 'text-stone-500'}>{item.icon}</span>}
              <span className="flex-1">{item.label}</span>
              {(item.note !== undefined || item.checked) && (
                <span className="flex items-center gap-1.5 text-xs text-stone-500 tabular-nums">
                  {item.note}
                  <span className="w-4 text-accent" aria-hidden>
                    {item.checked && (item.checkedMark ?? <Check size={16} />)}
                  </span>
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
