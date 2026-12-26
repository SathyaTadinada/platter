import { ChartLine, Disc3, LibraryBig, PanelLeftClose, PanelLeftOpen, ScanBarcode, Search, Settings2, type LucideIcon } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { Link, useLocation } from 'wouter'
import { useYourPage } from '../hooks/cloud'
import { useHousehold } from '../hooks/household'
import { useLogoSpin } from '../hooks/logoSpin'
import { useSession } from '../hooks/session'
import { onRoot, sectionFor, tabAgain, tabTarget, type Section } from '../lib/nav'
import { ProfileLink } from './Profile'
import { plural } from '../lib/format'
import { readPref, writePref } from '../lib/prefs'

const tabs: { section: Section; label: string; Icon: LucideIcon }[] = [
  { section: 'collection', label: 'Collection', Icon: LibraryBig },
  { section: 'scan', label: 'Scan', Icon: ScanBarcode },
  { section: 'search', label: 'Search', Icon: Search },
  { section: 'stats', label: 'Stats', Icon: ChartLine },
  { section: 'settings', label: 'Settings', Icon: Settings2 },
]

// the tab the page being shown lives in (see lib/nav)
function useCurrent() {
  const [path] = useLocation()
  return (section: Section) => sectionFor(path) === section
}

// A tab's icon, with a dot on Settings until an invitation to a household is answered
function TabIcon({ section, Icon, size }: { section: Section; Icon: LucideIcon; size: number }) {
  const waiting = useHousehold().state?.invites.length ?? 0
  const dot = section === 'settings' && waiting > 0
  return (
    <span className="relative shrink-0">
      <Icon size={size} aria-hidden />
      {dot && (
        <span className="absolute -top-0.5 -right-1 size-2 rounded-full bg-red-500">
          <span className="sr-only">{plural(waiting, 'invitation')}</span>
        </span>
      )}
    </span>
  )
}

// each tab opens its first page, as it was left, or goes to the top of it when it's showing
function useTarget() {
  const [path] = useLocation()
  return (section: Section) => ({
    ...tabTarget(section, path),
    onClick: (e: MouseEvent) => {
      if (!onRoot(section, path)) return
      e.preventDefault()
      tabAgain()
    },
  })
}

// Phones and tablets: tab bar at the bottom, part of the layout (not fixed),
// so the iOS keyboard can't leave it stranded mid-screen.
export function BottomNav() {
  const isCurrent = useCurrent()
  const targetOf = useTarget()
  return (
    <nav className="shrink-0 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden dark:border-stone-800 dark:bg-stone-950">
      <ul className="mx-auto flex max-w-xl">
        {tabs.map(({ section, label, Icon }) => (
          <li key={section} className="flex-1">
            <Link
              {...targetOf(section)}
              aria-current={isCurrent(section) ? 'page' : undefined}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium ${
                isCurrent(section) ? 'text-accent' : 'text-stone-500'
              }`}
            >
              <TabIcon section={section} Icon={Icon} size={22} />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const COLLAPSED_KEY = 'platter.sidebarCollapsed'

const loadCollapsed = () => readPref(COLLAPSED_KEY) === '1'

// Desktop: sidebar, collapsible to icons only. The logo, icons, and picture keep their place either way, so
// only the edge and the button move while the names fade.
export function SideNav() {
  const isCurrent = useCurrent()
  const targetOf = useTarget()
  const { session } = useSession()
  const [collapsed, setCollapsed] = useState(loadCollapsed)
  const yours = useYourPage()
  const logo = useLogoSpin()

  function toggle() {
    setCollapsed(!collapsed)
    writePref(COLLAPSED_KEY, collapsed ? '0' : '1')
  }

  const fade = `whitespace-nowrap transition-opacity duration-200 ${collapsed ? 'pointer-events-none opacity-0' : ''}`
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <nav
      className={`hidden shrink-0 flex-col overflow-hidden border-r border-stone-200 bg-white px-3 py-5 transition-[width] duration-200 lg:flex print:hidden dark:border-stone-800 dark:bg-stone-950 ${
        collapsed ? 'w-[4.5rem]' : 'w-64'
      }`}
    >
      <div className={`relative mb-8 flex pl-[7px] transition-[padding] duration-200 ${collapsed ? 'pb-10' : ''}`}>
        <Link href="/" className="flex items-center gap-2.5 text-[1.75rem] font-bold tracking-tight" aria-label="Platter" {...logo.hover}>
          <Disc3 size={34} {...logo.disc} aria-hidden />
          <span className={fade}>Platter</span>
        </Link>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`absolute rounded-lg p-1.5 text-stone-500 transition-[top,right] duration-200 ${collapsed ? 'top-[50px] right-[7px]' : 'top-[5px] right-1'} hover:bg-stone-100 hover:text-stone-900 dark:hover:bg-stone-900 dark:hover:text-stone-100`}
        >
          <ToggleIcon size={20} />
        </button>
      </div>
      <ul className="space-y-1">
        {tabs.map(({ section, label, Icon }) => (
          <li key={section}>
            <Link
              {...targetOf(section)}
              aria-current={isCurrent(section) ? 'page' : undefined}
              title={collapsed ? label : undefined}
              className={`flex items-center gap-3 overflow-hidden rounded-lg px-3.5 py-2 font-medium ${
                isCurrent(section)
                  ? 'bg-stone-100 text-accent dark:bg-stone-900'
                  : 'text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-900'
              }`}
            >
              <TabIcon section={section} Icon={Icon} size={20} />
              <span className={fade}>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
      {session && (
        <ProfileLink
          to={yours}
          compact={collapsed}
          className="mt-auto overflow-hidden rounded-lg px-1.5 py-2 hover:bg-stone-100 dark:hover:bg-stone-900"
        />
      )}
    </nav>
  )
}
