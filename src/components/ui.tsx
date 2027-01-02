import { Haptic } from './Haptic'
import { backLabel, backTarget, noteBack, rememberTitle, subscribeNav } from '../lib/nav'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink as ExternalIcon,
  Info,
  Plus,
  Search,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { useContext, useEffect, useId, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'wouter'
import { HeaderSlot, PageShown } from './PageArea'

// What a thing looks like says what it does. Buttons that do something are rounded rectangles (Button).
// Pills are chips: 36 px and filled when they can be tapped, 24 px and paler when they only say something.
// Anything smaller than 44 px takes taps a little past its edges, with an ::after.

// The title of a section, wherever it is
export const headingClass = 'text-sm font-semibold text-stone-500'

const tall = 'after:absolute after:inset-x-0 after:-inset-y-1'
export const chipFill = 'bg-stone-900/10 hover:bg-stone-900/15 dark:bg-white/10 dark:hover:bg-white/15'
const chipOn = 'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg'
// without the size of its text and the room beside it, for chips that have to fit on one line
export const chipShape = `relative inline-flex min-h-9 items-center gap-1.5 rounded-full font-medium transition-colors disabled:opacity-40 ${tall}`
export const chipClass = (on = false) => `${chipShape} px-3 text-sm ${on ? chipOn : chipFill}`

// A label that can't be tapped. It brings its own colors, or takes these.
export const tagShape = 'rounded-full px-2 py-1 text-xs leading-4 font-medium'
export const tagClass = `${tagShape} bg-stone-900/5 text-stone-600 dark:bg-white/5 dark:text-stone-400`

type Variant = 'primary' | 'secondary' | 'tinted' | 'ghost' | 'destructive' | 'danger'

// Hovering or pressing only ever fades colors, here and everywhere else. Fading opacity or size makes Safari
// draw the button on its own until it's done, up to a pixel off, so it jumps.
const variants: Record<Variant, string> = {
  primary:
    'bg-stone-900 text-white dark:bg-accent dark:text-accent-fg hover:bg-stone-900/90 active:bg-stone-900/80 dark:hover:bg-accent/90 dark:active:bg-accent/80',
  secondary:
    'bg-stone-200 text-stone-900 dark:bg-stone-800 dark:text-stone-100 hover:bg-stone-200/90 active:bg-stone-200/80 dark:hover:bg-stone-800/90 dark:active:bg-stone-800/80',
  // secondary on a record's page, where the cover's colors behind it would hide a plain gray
  tinted: `text-stone-900 dark:text-stone-100 ${chipFill}`,
  ghost: 'text-stone-700 dark:text-stone-300 active:bg-stone-200 hover:bg-stone-100 dark:active:bg-stone-800 dark:hover:bg-stone-900',
  // red text for anything that removes or leaves; solid red only for the final yes in a confirmation
  destructive:
    'bg-stone-200 text-red-700 dark:bg-stone-800 dark:text-red-400 hover:bg-stone-200/90 active:bg-stone-200/80 dark:hover:bg-stone-800/90 dark:active:bg-stone-800/80',
  danger: 'bg-red-600 text-white active:bg-red-600/80',
}

// sm sits beside other things: in a header, a row, or a card. A min-h or px in extra loses to the ones
// here, so a new size goes in this list.
type Size = 'sm' | 'md'
const sizes: Record<Size, string> = {
  sm: 'relative min-h-10 px-3.5 text-sm after:absolute after:inset-x-0 after:-inset-y-0.5',
  md: 'min-h-12 px-4 text-base',
}

export const buttonClass = (variant: Variant = 'primary', extra = '', size: Size = 'md') =>
  `inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-40 ${sizes[size]} ${variants[variant]} ${extra}`

export function Button({
  variant,
  size,
  className = '',
  haptic,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; haptic?: boolean }) {
  return (
    <button type="button" className={buttonClass(variant, `${haptic ? 'relative' : ''} ${className}`, size)} {...props}>
      {children}
      {haptic && <Haptic />}
    </button>
  )
}

// A text field in a form, and a shorter one that goes beside sm buttons
const fieldLook =
  'w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 text-base dark:border-stone-700 dark:bg-stone-900 read-only:bg-stone-100 read-only:text-stone-500 dark:read-only:bg-stone-800 dark:read-only:text-stone-400'
export const fieldClass = `min-h-12 ${fieldLook}`
export const smallFieldClass = `min-h-11 ${fieldLook}`

export function ExternalLink({ children, className = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  // The last word and the icon stay on one line, so the icon never wraps on its own
  const text = typeof children === 'string' ? children : null
  const split = text ? text.lastIndexOf(' ') + 1 : 0
  const icon = <ExternalIcon size={14} aria-hidden className="ml-1 inline align-[-2px]" />
  return (
    // inline rather than flex, so selecting a sentence carries on through the link
    <a target="_blank" rel="noopener" className={`underline underline-offset-2 ${className}`} {...props}>
      {text ? text.slice(0, split) : children}
      <span className="whitespace-nowrap">
        {text ? text.slice(split) : '⁠'}
        {icon}
      </span>
    </a>
  )
}

type Tone = 'info' | 'warn' | 'success' | 'error'

const tones: Record<Tone, string> = {
  info: 'bg-stone-100 text-stone-800 dark:bg-stone-900 dark:text-stone-200',
  warn: 'bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  success: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
  error: 'bg-red-50 text-red-900 dark:bg-red-950/60 dark:text-red-200',
}

// Something a page needs didn't load
export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div className="space-y-3">
      <Notice tone="error">{error.message}</Notice>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  )
}

// Filters what's on the page as you type. The browser's own clear button is swapped for one that looks
// the same everywhere.
export function SearchField({
  label,
  value,
  onChange,
  className = '',
  tall,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  label: string
  value: string
  onChange: (text: string) => void
  tall?: boolean
}) {
  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <Search
        size={18}
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-stone-500 ${tall ? 'left-3.5' : 'left-3'}`}
        aria-hidden
      />
      <input
        type="search"
        autoComplete="off"
        {...props}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-xl border border-stone-300 bg-white pr-10 pl-10 text-base dark:border-stone-700 dark:bg-stone-900 [&::-webkit-search-cancel-button]:hidden ${tall ? 'min-h-12' : 'min-h-11'}`}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="absolute top-1/2 right-2 -translate-y-1/2 p-1.5 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
        >
          <X size={18} />
        </button>
      )}
    </label>
  )
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const icon = tone === 'success' ? <Check size={18} /> : tone === 'info' ? null : <TriangleAlert size={18} />
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex gap-2 rounded-xl px-3 py-2.5 text-sm ${tones[tone]}`}>
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0">{children}</div>
    </div>
  )
}

// What a page or section shows in place of a list with nothing in it
export function Empty({ icon: Icon, title, text, actions }: { icon?: LucideIcon; title: string; text?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      {Icon && <Icon size={48} className="text-stone-400" aria-hidden />}
      <p className="text-lg font-semibold">{title}</p>
      {text && <p className="max-w-xs text-balance text-stone-500">{text}</p>}
      {actions && <div className="mt-2 flex gap-2">{actions}</div>}
    </div>
  )
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex animate-appear items-center justify-center gap-3 py-10 text-stone-500" role="status">
      <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      {label}
    </div>
  )
}

// Every page shares one container so titles line up; narrow pages just keep
// their content to a readable width, left-aligned
const container = 'mx-auto w-full max-w-7xl px-4 lg:px-8'
// Columns that end a page: a grid keeps its sections' margins to itself, so this takes the last one's back
export const endsPage = 'lg:-mb-6'
const widths = { narrow: 'max-w-2xl', wide: 'max-w-6xl', full: '' }

// Page with a header that stays put and covers the status bar area,
// so scrolled content never shows through behind the clock.
export function Screen({
  title,
  back,
  children,
  actions,
  toolbar,
  width = 'narrow',
  backdrop,
  fill,
}: {
  title: ReactNode
  back?: string | (() => void)
  children: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode // stays pinned under the title
  width?: keyof typeof widths
  backdrop?: string // image shown blurred behind the top of the page
  fill?: boolean // content stretches to the bottom of the screen, so something can sit there with mt-auto
}) {
  const goBack = useBack(typeof back === 'string' ? back : undefined)
  // where Back leads, named next to the arrow where there's room
  const backName = useSyncExternalStore(subscribeNav, () => (back ? backLabel(typeof back === 'string' ? back : undefined) : undefined))
  // the browser tab (and history menu) names the page, and so does the Back button of the next one
  const shown = useContext(PageShown)
  useEffect(() => {
    if (!shown) return
    document.title = typeof title === 'string' && title ? `${title} · Platter` : 'Platter'
    rememberTitle(typeof title === 'string' ? title : '')
  }, [title, shown])
  // over the scrolling area where there's a place for it, with room its size left at the top of the page
  const slot = useContext(HeaderSlot)
  const [header, setHeader] = useState<HTMLElement | null>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    if (!header || !slot) return
    const measure = () => setHeight(header.offsetHeight)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(header)
    return () => watch.disconnect()
  }, [header, slot])
  const bar = (
    <header
      ref={setHeader}
      className={`${slot ? '' : 'sticky top-0 z-10'} border-b print:hidden border-stone-200/70 pt-[var(--header-inset,env(safe-area-inset-top))] backdrop-blur-xl standalone:bg-stone-50 standalone:backdrop-blur-none dark:border-stone-800/70 dark:standalone:bg-stone-950 ${
        backdrop ? 'bg-stone-50/70 dark:bg-stone-950/70' : 'bg-stone-50/95 dark:bg-stone-950/95'
      }`}
    >
      {/* as wide as the content below, so the actions end where it does. */}
      <div className={container}>
        <div className={`${widths[width]} flex min-h-14 items-center gap-1 lg:min-h-16`}>
          {back && (
            <button
              type="button"
              aria-label={backName ? `Back to ${backName}` : 'Back'}
              // only the text darkens: a gray pill looked out of place over a record's colors
              className={`relative -ml-2 flex min-w-0 shrink-0 items-center rounded-full p-2 transition-colors after:absolute after:-inset-0.5 hover:text-stone-900 active:text-stone-900 sm:text-stone-500 dark:hover:text-stone-100 dark:active:text-stone-100 ${
                backName ? 'sm:mr-1 sm:pr-3' : ''
              }`}
              onClick={() => (typeof back === 'function' ? back() : goBack())}
            >
              <ChevronLeft className="shrink-0" />
              {backName && <span className="hidden max-w-40 truncate text-sm font-medium sm:inline">{backName}</span>}
            </button>
          )}
          {/* a tab's name is only a label, but a record's or a search's is worth copying */}
          <h1
            className={`min-w-0 flex-1 truncate text-[min(1.25rem,6vw)] leading-7 font-bold tracking-tight lg:text-2xl ${back ? 'select-text' : ''}`}
          >
            {title}
          </h1>
          {actions}
        </div>
      </div>
      {toolbar && (
        <div className={`${container} pb-3`}>
          <div className={widths[width]}>{toolbar}</div>
        </div>
      )}
    </header>
  )
  return (
    <>
      {slot && createPortal(bar, slot)}
      <div className={`relative isolate ${fill ? 'flex min-h-full flex-col' : ''}`}>
        {backdrop && (
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[28rem] overflow-hidden" aria-hidden>
            <img src={backdrop} alt="" className="size-full scale-125 object-cover opacity-40 blur-3xl saturate-150 dark:opacity-30" />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent to-stone-50 dark:to-stone-950" />
          </div>
        )}
        {slot ? <div className="shrink-0 print:hidden" style={{ height }} aria-hidden /> : bar}
        {/* on wide screens the space at the end is a margin, so the last section's own falls inside it instead of adding to it */}
        <div className={`${container} pt-4 pb-8 lg:pt-6 ${fill ? 'flex flex-1 flex-col lg:pb-6' : 'lg:flow-root lg:pb-0'}`}>
          <div className={`${widths[width]} ${fill ? 'flex w-full flex-1 flex-col' : 'lg:mb-6'}`}>{children}</div>
        </div>
      </div>
    </>
  )
}

// A line of words that's tapped like a button: takes taps a little above and below it
export const wordsClass = 'relative after:absolute after:-inset-x-2 after:-inset-y-3'

// Words to tap beside a title
export const linkClass = `${wordsClass} shrink-0 text-sm text-stone-500 hover:text-stone-900 dark:hover:text-stone-100`
const sectionLink = `ml-auto ${linkClass}`

// info: a note about the section, behind an (i) next to the title. Or the section shows more
// itself: details is whether that's open, and the (i) toggles it.
// link: a way on from the section (See all, someone's profile), at the end of its title. action: the
// same, for something done right here.
export function Section({
  title,
  info,
  details,
  link,
  action,
  children,
}: {
  title?: string
  info?: ReactNode
  details?: { open: boolean; toggle: () => void }
  link?: { label: string; href: string }
  action?: { label: string; onClick: () => void }
  children: ReactNode
}) {
  const [noteOpen, setNoteOpen] = useState(false)
  const open = details ? details.open : noteOpen
  return (
    <section className="mb-6">
      {title && (
        <div className="mb-2 flex items-center gap-1 px-1">
          <h2 className={headingClass}>{title}</h2>
          {(info || details) && (
            <button
              type="button"
              aria-label={`About ${title.toLowerCase()}`}
              aria-expanded={open}
              onClick={() => (details ? details.toggle() : setNoteOpen(!open))}
              className={`relative -my-1.5 rounded-full p-1.5 after:absolute after:-inset-[9px] hover:bg-stone-200 dark:hover:bg-stone-800 ${open ? 'text-stone-900 dark:text-stone-100' : 'text-stone-500'}`}
            >
              <Info size={14} />
            </button>
          )}
          {link && (
            <Link href={link.href} className={sectionLink}>
              {link.label}
            </Link>
          )}
          {action && (
            <button type="button" onClick={action.onClick} className={sectionLink}>
              {action.label}
            </button>
          )}
        </div>
      )}
      {info && !details && open && <p className="mb-3 px-1 text-sm text-stone-500">{info}</p>}
      <div className="space-y-3">{children}</div>
    </section>
  )
}

// Inputs that look like plain values until hovered or focused
export const inline =
  'min-h-11 w-full min-w-0 rounded-lg bg-transparent px-2 text-right font-medium placeholder:font-normal placeholder:text-stone-500 hover:bg-stone-100 focus:bg-stone-100 focus:outline-none focus:ring-2 focus:ring-accent/60 dark:hover:bg-stone-800 dark:focus:bg-stone-800'

// a plain card. Card adds the room inside and a shadow.
export const cardClass = 'rounded-2xl bg-white ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-800'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`${cardClass} p-4 shadow-sm ${className}`}>{children}</div>
}

// A button with words in a page's header. danger: red, for one that clears or deletes.
export function HeaderButton({ danger, className = 'flex', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      className={`relative shrink-0 items-center gap-2 rounded-full px-3 py-2 text-sm font-medium after:absolute after:inset-x-0 after:-inset-y-1 hover:bg-stone-200 active:bg-stone-200 dark:hover:bg-stone-800 dark:active:bg-stone-800 ${
        danger ? 'text-red-600 dark:text-red-400' : 'text-stone-700 dark:text-stone-300'
      } ${className}`}
      {...props}
    />
  )
}

// a bar of buttons that stays at the bottom while the page scrolls
export const floatingBar = 'mx-auto max-w-lg rounded-2xl bg-white p-3 shadow-xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700'

// a card of rows with lines between them
export const listClass = `${cardClass} divide-y divide-stone-200 overflow-clip dark:divide-stone-800`

// Grouped list, like iOS settings
export function List({ children }: { children: ReactNode }) {
  return <ul className={listClass}>{children}</ul>
}

// On the corner of an icon (in something relative): this way to what's waiting for an answer
export function Dot({ children }: { children?: ReactNode }) {
  return <span className="absolute -top-[0.5px] -right-[2.5px] size-2 rounded-full bg-red-500">{children}</span>
}

type RowProps = {
  icon?: ReactNode
  label: ReactNode
  detail?: ReactNode
  value?: ReactNode
  trailing?: ReactNode
  href?: string
  onClick?: () => void
  danger?: boolean
  dot?: boolean // something behind it is waiting for an answer, which value says
}

export function Row({ icon, label, detail, value, trailing, href, onClick, danger, dot }: RowProps) {
  const outside = href?.startsWith('https://')
  const End = outside ? ExternalIcon : ChevronRight
  const body = (
    <>
      {icon && (
        <span className={`relative shrink-0 ${danger ? 'text-red-600 dark:text-red-400' : 'text-stone-500'}`}>
          {icon}
          {dot && <Dot />}
        </span>
      )}
      {/* a control that doesn’t fit beside its label goes under it */}
      <div className={`flex-1 ${trailing ? 'min-w-min' : 'min-w-0 wrap-anywhere'}`}>
        <p className={`line-clamp-2 ${danger ? 'text-red-600 dark:text-red-400' : ''}`}>{label}</p>
        {detail && <p className="line-clamp-2 text-sm text-stone-500">{detail}</p>}
      </div>
      {value && <span className="shrink-0 text-sm text-stone-500">{value}</span>}
      {trailing && <span className="ml-auto flex shrink-0 items-center">{trailing}</span>}
      {href && <End size={outside ? 16 : 18} className="shrink-0 text-stone-400" aria-hidden />}
    </>
  )
  // a setting, not text to copy, so dragging across a list doesn't sweep the rows up
  const cls = `flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left select-none ${trailing ? 'flex-wrap' : ''}`
  const interactive = 'hover:bg-stone-50 active:bg-stone-100 dark:hover:bg-stone-800/50 dark:active:bg-stone-800'
  return (
    <li>
      {outside ? (
        <a href={href} target="_blank" rel="noopener noreferrer" draggable={false} className={`${cls} ${interactive}`}>
          {body}
        </a>
      ) : href ? (
        // a row is a place to go, not something to drag out
        <Link href={href} draggable={false} className={`${cls} ${interactive}`}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={`${cls} ${interactive}`}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  )
}

// A row in a List that opens what's behind it in place: settings that are set once and then left,
// summed up in its value while closed
export function ExpandRow({
  icon,
  label,
  value,
  children,
}: {
  icon?: ReactNode
  label: ReactNode
  value?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-left select-none hover:bg-stone-50 active:bg-stone-100 dark:hover:bg-stone-800/50 dark:active:bg-stone-800"
      >
        {icon && <span className="shrink-0 text-stone-500">{icon}</span>}
        <span className="min-w-0 flex-1">{label}</span>
        {value && <span className="min-w-0 truncate text-sm text-stone-500">{value}</span>}
        <ChevronDown size={18} aria-hidden className={`shrink-0 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={id} className="border-t border-stone-200 dark:border-stone-800">
          {children}
        </div>
      )}
    </li>
  )
}

// What a set of switches comes to, for a closed ExpandRow
export function howMany(on: string[], all: string[]): string {
  if (!on.length) return 'None'
  if (on.length === all.length) return 'All'
  return `${on.length} of ${all.length}`
}

// A chip that's picked or not: a plus while it's off, a tick once it's on, so it keeps its width and
// the ones around it don't move when it's tapped
export function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`${chipShape} pr-3.5 pl-3 text-sm ${
        on ? chipOn : 'bg-white ring-1 ring-stone-200 hover:bg-stone-50 dark:bg-stone-900 dark:ring-stone-800 dark:hover:bg-stone-800'
      }`}
    >
      {on ? <Check size={14} aria-hidden /> : <Plus size={14} aria-hidden className="text-stone-400" />}
      {children}
      <Haptic />
    </button>
  )
}

// A choice that narrows a list down, with how many it leaves
export function FilterChip({
  label,
  count,
  on,
  disabled,
  onClick,
}: {
  label: string
  count: number
  on: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled} className={chipClass(on)}>
      {label} {/* set apart so a number value and its count don't run together */}
      <span
        className={`rounded-full px-1.5 text-xs tabular-nums ${on ? 'bg-white/20' : 'bg-white/70 text-stone-600 dark:bg-white/10 dark:text-stone-300'}`}
      >
        {count}
      </span>
      <Haptic />
    </button>
  )
}

// A row of mutually exclusive buttons, like the Scan modes or a chart's grouping.
// "sm" is the compact one used inside cards; "card" sits it on a white card.
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  size = 'md',
  card = false,
  className = '',
}: {
  label: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  card?: boolean
  className?: string
}) {
  const sm = size === 'sm'
  return (
    <div
      role="group"
      aria-label={label}
      className={`${sm ? 'inline-flex gap-1 rounded-lg p-0.5' : 'grid gap-1 rounded-xl p-1'} ${sm || card ? 'bg-stone-100' : 'bg-stone-200'} dark:bg-stone-800 ${className}`}
      style={sm ? undefined : { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`font-medium ${sm ? 'relative min-w-10 rounded-md px-2.5 py-1 text-xs after:absolute after:-inset-x-0.5 after:-inset-y-2.5' : 'relative inline-flex min-h-9 after:absolute after:-inset-x-0.5 after:-inset-y-1 items-center justify-center gap-1.5 rounded-lg text-[min(0.875rem,4.2vw)] leading-5'} ${
            value === o.value ? 'bg-white shadow-sm dark:bg-stone-950' : 'text-stone-600 dark:text-stone-400'
          }`}
        >
          {o.icon}
          {o.label}
          <Haptic silent={value === o.value} />
        </button>
      ))}
    </div>
  )
}

// An on/off setting. Put it in a <label> with its name so tapping the name flips it too.
export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (on: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors after:absolute after:-inset-2 disabled:opacity-40 ${
        checked ? 'bg-accent' : 'bg-stone-300 dark:bg-stone-700'
      }`}
    >
      <span
        className={`inline-block size-6 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5.5' : 'translate-x-0.5'}`}
      />
      <Haptic />
    </button>
  )
}

// The ::after pads the hit area out to at least 44px for fingers without changing the look
const iconClass =
  'relative rounded-full p-2 text-stone-700 after:absolute after:-inset-1.5 hover:bg-stone-900/8 active:bg-stone-900/8 disabled:opacity-40 max-[359px]:p-1.5 dark:text-stone-300 dark:hover:bg-white/10 dark:active:bg-white/10'

// An icon in a toolbar that goes somewhere: in the app, or (external) out to another site
export function IconLink({ label, href, external, children }: { label: string; href: string; external?: boolean; children: ReactNode }) {
  return external ? (
    <a href={href} target="_blank" rel="noopener" aria-label={label} title={label} className={iconClass}>
      {children}
    </a>
  ) : (
    <Link href={href} aria-label={label} title={label} className={iconClass}>
      {children}
    </Link>
  )
}

// danger: turns red on hover, for buttons that delete, remove, or sign something out
export function IconButton({
  label,
  children,
  danger,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`${iconClass} ${danger ? 'hover:text-red-600 dark:hover:text-red-400' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}

// Back to the previous page in this tab, or to the fallback if there isn't one
export function useBack(fallback?: string) {
  const [, navigate] = useLocation()
  return () => {
    const t = backTarget(fallback)
    noteBack()
    if ('history' in t) history.back()
    else navigate(t.to, { replace: true, state: t.state })
  }
}
