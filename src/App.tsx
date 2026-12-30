import { Disc3 } from 'lucide-react'
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { buttonClass, Spinner } from './components/ui'
import { Link, Redirect, Route, Router, Switch, useLocation, useSearch, type BaseLocationHook, type BaseSearchHook } from 'wouter'
import { useBrowserLocation, useSearch as useBrowserSearch } from 'wouter/use-browser-location'
import { loadSession } from './auth/auth'
import { finishOAuth } from './auth/oauthFlow'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BottomNav, SideNav } from './components/Nav'
import { PageArea, Slide } from './components/PageArea'
import { GuestPicks } from './components/GuestPicks'
import { SideTimer } from './components/SideTimer'
import { StatusBar } from './components/StatusBar'
import { toast, Toaster } from './components/Toaster'
import { SignInAgain } from './components/SignInAgain'
import { pruneCache } from './db/cache'
import type { Session } from './db/db'
import { useSignOut } from './hooks/signOut'
import { CloudProvider } from './hooks/cloud'
import { HouseholdProvider } from './hooks/household'
import { useLogoSpin } from './hooks/logoSpin'
import { useSearchKey } from './hooks/searchKey'
import { SessionProvider, useSession } from './hooks/session'
import { QueueProvider } from './hooks/queue'
import { SyncProvider } from './hooks/sync'
import { useKeepPlayFields, usePlayFields, useTrimPlays } from './hooks/plays'
import { setPlayFields } from './lib/plays'
import { useSavedScroll } from './hooks/savedScroll'
import { useNewRecordPrices } from './hooks/prices'
import { loadPages, page } from './lib/page'
import { rememberScroll, sectionFor, trackLocation } from './lib/nav'
import { signInWithOAuth } from './lib/signIn'
import { Batch } from './screens/Batch'
import { Results } from './screens/Results'
import { Collection } from './screens/Collection'
import { Record } from './screens/Record'
import { Release } from './screens/Release'
import { Scan } from './screens/Scan'
import { Search } from './screens/Search'
import { Settings } from './screens/Settings'
import { Welcome } from './screens/Welcome'

// Pages most visits don't open load the first time they're needed, so opening the app reads less code.
// The service worker keeps them all, so they still open offline.
const About = page(() => import('./screens/About').then((m) => m.About))
const Privacy = page(() => import('./screens/Privacy').then((m) => m.Privacy))
const Artist = page(() => import('./screens/Artist').then((m) => m.Artist))
const Crates = page(() => import('./screens/Crates').then((m) => m.Crates))
const Import = page(() => import('./screens/Import').then((m) => m.Import))
const Account = page(() => import('./screens/Account').then((m) => m.Account))
const Admin = page(() => import('./screens/Admin').then((m) => m.Admin))
const Following = page(() => import('./screens/Following').then((m) => m.Following))
const Profile = page(() => import('./screens/Profile').then((m) => m.Profile))
const Guest = page(() => import('./screens/Guest').then((m) => m.Guest))
const ProfilePeople = page(() => import('./screens/profile/People').then((m) => m.ProfilePeople))
const VisitorRelease = page(() => import('./screens/release/Visitor').then((m) => m.VisitorRelease))
const Setup = page(() => import('./screens/Setup').then((m) => m.Setup))
const ListenBrainz = page(() => import('./screens/ListenBrainz').then((m) => m.ListenBrainz))
const Lastfm = page(() => import('./screens/Lastfm').then((m) => m.Lastfm))
const NowPlaying = page(() => import('./screens/NowPlaying').then((m) => m.NowPlaying))
const Stats = page(() => import('./screens/Stats').then((m) => m.Stats))
const Report = page(() => import('./screens/Report').then((m) => m.Report))
const YourYear = page(() => import('./screens/YourYear').then((m) => m.YourYear))
const Wantlist = page(() => import('./screens/Wantlist').then((m) => m.Wantlist))
const Household = page(() => import('./screens/account/Household').then((m) => m.Household))
const Connections = page(() => import('./screens/account/Connections').then((m) => m.Connections))

type Boot = { state: 'loading' } | { state: 'failed'; error: Error } | { state: 'ready'; session: Session | null; error?: string }

type Ready = Extract<Boot, { state: 'ready' }>

async function start(): Promise<Ready> {
  pruneCache().catch(() => {})
  // hourly too, so photos and prices don't outstay six hours in an app left open
  setInterval(() => pruneCache().catch(() => {}), 60 * 60 * 1000)
  let error: string | undefined
  // Discogs sends people back here after they approve Platter
  if (location.pathname === '/auth/callback') {
    try {
      const { token, secret } = await finishOAuth(location.search)
      const session = await signInWithOAuth(token, secret)
      history.replaceState(null, '', '/')
      return { state: 'ready', session }
    } catch (e) {
      // logging in again didn't work, but whoever was signed in still is
      history.replaceState(null, '', '/')
      error = (e as Error).message
    }
  }
  const session = (await loadSession()) ?? null
  if (session?.kind === 'demo') await import('./demo')
  // a shared ?demo link opens the demo, unless someone is already signed in
  if (!session && new URLSearchParams(location.search).has('demo')) {
    const { enterDemo } = await import('./demo')
    history.replaceState(null, '', '/')
    return { state: 'ready', session: await enterDemo() }
  }
  if (session && error) toast(error, { tone: 'error' })
  return { state: 'ready', session, error }
}

// module-level so it runs once, even if the component mounts twice
let booting: Promise<Ready> | null = null

function useBoot(): Boot {
  const [boot, setBoot] = useState<Boot>({ state: 'loading' })
  useEffect(() => {
    booting ??= start()
    booting.then(setBoot, (error: Error) => setBoot({ state: 'failed', error }))
  }, [])
  return boot
}

// For the error screen to show what went wrong while opening
function Throw({ error }: { error: Error }): never {
  throw error
}

export default function App() {
  const boot = useBoot()
  if (boot.state === 'loading') return <Spinner label="Opening Platter" />
  if (boot.state === 'failed') {
    return (
      <ErrorBoundary>
        <Throw error={boot.error} />
      </ErrorBoundary>
    )
  }
  return (
    <ErrorBoundary>
      <SessionProvider initial={boot.session}>
        <Routes error={boot.error} />
      </SessionProvider>
    </ErrorBoundary>
  )
}

function Routes({ error }: { error?: string }) {
  const { session } = useSession()
  const [path] = useLocation()
  const search = useSearch()
  useEffect(() => trackLocation(path, search), [path, search])

  if (!session) {
    return (
      <Suspense fallback={<Spinner />}>
        <Switch>
          <Route path="/about" component={About} />
          <Route path="/privacy" component={Privacy} />
          {/* a record opened from someone's profile, read-only */}
          <Route path="/release/:id">
            {(p) => (
              <Visitor>
                <VisitorRelease id={p.id!} />
              </Visitor>
            )}
          </Route>
          {/* asking for a record at someone's place, from the code on their screen */}
          <Route path="/guest">
            <Visitor>
              <Guest />
            </Visitor>
          </Route>
          {/* a profile is for anyone with the link, signed in or not */}
          <Route path="/u/:username/people">
            {(p) => (
              <Visitor>
                <ProfilePeople username={p.username!} />
              </Visitor>
            )}
          </Route>
          <Route path="/u/:username">
            {(p) => (
              <Visitor>
                <Profile key={p.username} username={p.username!} />
              </Visitor>
            )}
          </Route>
          <Route>
            <Welcome error={error} />
          </Route>
        </Switch>
      </Suspense>
    )
  }

  return (
    <SyncProvider>
      <CloudProvider>
        <HouseholdProvider>
          <QueueProvider>
            <Shell>
              <ErrorBoundary path={path}>
                <Suspense fallback={<Spinner />}>
                  <Slide />
                  <Switch>
                    <Route path="/collection/:id">{(p) => <Record key={p.id} id={p.id} />}</Route>
                    <Route path="/release/:id">{(p) => <Release key={p.id} id={p.id} />}</Route>
                    <Route path="/artist">{() => <Artist key={search} />}</Route>
                    <Route path="/scan" component={Scan} />
                    <Route path="/batch" component={Batch} />
                    <Route path="/import" component={Import} />
                    <Route path="/search" component={Search} />
                    <Route path="/results" component={Results} />
                    <Route path="/setup" component={Setup} />
                    <Route path="/settings" component={Settings} />
                    <Route path="/crates" component={Crates} />
                    <Route path="/wantlist" component={Wantlist} />
                    <Route path="/report" component={Report} />
                    <Route path="/stats" component={Stats} />
                    <Route path="/stats/year/:year?">{(p) => <YourYear year={p.year} />}</Route>
                    <Route path="/play" component={NowPlaying} />
                    <Route path="/listenbrainz" component={ListenBrainz} />
                    <Route path="/lastfm" component={Lastfm} />
                    <Route path="/account" component={Account} />
                    <Route path="/account/people" component={Connections} />
                    <Route path="/account/household" component={Household} />
                    <Route path="/account/profile">
                      <Redirect to="/account" replace />
                    </Route>
                    <Route path="/sync">
                      <Redirect to="/account" replace />
                    </Route>
                    <Route path="/admin" component={Admin} />
                    <Route path="/following" component={Following} />
                    <Route path="/u/:username/people">{(p) => <ProfilePeople username={p.username!} />}</Route>
                    <Route path="/u/:username">{(p) => <Profile key={p.username} username={p.username!} />}</Route>
                    <Route path="/guest" component={Guest} />
                    <Route path="/value" component={Stats} />
                    <Route path="/about" component={About} />
                    <Route path="/privacy" component={Privacy} />
                    {/* an address that isn't a page goes home, so the bar doesn't keep saying it */}
                    <Route>
                      <Redirect to="/" replace />
                    </Route>
                  </Switch>
                </Suspense>
              </ErrorBoundary>
            </Shell>
          </QueueProvider>
        </HouseholdProvider>
      </CloudProvider>
    </SyncProvider>
  )
}

// Around a profile opened from a shared link by someone without Platter: the app's name, and a
// way in, where the tabs would be
function Visitor({ children }: { children: ReactNode }) {
  const logo = useLogoSpin()
  return (
    <CloudProvider>
      <div className="fixed inset-0 flex flex-col">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-stone-200 bg-white px-4 pt-[env(safe-area-inset-top)] dark:border-stone-800 dark:bg-stone-950">
          <Link href="/" className="flex min-h-14 items-center gap-2 text-xl font-bold tracking-tight" {...logo.hover}>
            <Disc3 size={26} {...logo.disc} aria-hidden />
            Platter
          </Link>
          <Link href="/" className={buttonClass('primary', '', 'sm')}>
            Try Platter
          </Link>
        </header>
        <PageArea>
          <Slide />
          {children}
        </PageArea>
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30">
          <Toaster />
        </div>
      </div>
    </CloudProvider>
  )
}

function DemoBar() {
  const { session } = useSession()
  const leave = useSignOut()
  if (session?.kind !== 'demo') return null
  return (
    <div
      role="region"
      aria-label="Demo"
      className="flex shrink-0 items-center justify-center gap-3 bg-accent px-4 pt-[env(safe-area-inset-top)] text-sm text-accent-fg"
    >
      <p className="py-1.5">
        <b>Demo</b>
      </p>
      <button
        type="button"
        onClick={() => leave()}
        className="relative rounded-md bg-accent-fg px-2 py-0.5 font-medium text-accent after:absolute after:-inset-x-0.5 after:-inset-y-2.5 hover:opacity-90"
      >
        Exit
      </button>
    </div>
  )
}

// the gutter keeps room for a scroll bar that's always shown, so pages don't shift sideways
// when they grow tall enough to scroll (Collection and Stats, once they load)
const pageClass = '[scrollbar-gutter:stable] print:overflow-visible print:[container-type:normal]'

// Collection goes by the address it was last shown at, while it's kept behind another page
let homeSearch = ''
const useHomePath: BaseLocationHook = () => ['/', useBrowserLocation()[1]]
const useHomeSearch: BaseSearchHook = () => {
  const search = useBrowserSearch()
  if (location.pathname === '/') homeSearch = search
  return homeSearch
}

// Pinned to the screen edges rather than sized with 100dvh, which installed iOS apps get
// wrong at launch. Only the middle scrolls, so the header and tab bar stay put.
function Shell({ children }: { children: ReactNode }) {
  useSearchKey()
  useNewRecordPrices()
  useTrimPlays()
  // a profile's Stats counts plays the way the Stats page does, which needs the Discogs fields
  const playIds = usePlayFields()
  useEffect(() => setPlayFields(playIds), [playIds])
  useKeepPlayFields(playIds)
  // once the page that was opened has had its turn
  useEffect(() => {
    const t = setTimeout(loadPages, 2000)
    return () => clearTimeout(t)
  }, [])
  const { session } = useSession()
  const [path] = useLocation()
  const home = path === '/'
  // Collection stays as it is behind a page opened from it, so going back is immediate
  const kept = useRef(false)
  kept.current = home || (kept.current && sectionFor(path) === 'collection')
  useSavedScroll(path)

  return (
    // printed, it's just the page, running onto as many sheets as it needs
    <div className="fixed inset-0 flex flex-col print:static print:block">
      <div className="shrink-0 print:hidden">
        <DemoBar />
        <SignInAgain />
      </div>
      {/* either bar already covers the status bar area */}
      <div
        className={`flex min-h-0 flex-1 flex-col lg:flex-row print:block ${session?.kind === 'demo' || session?.expired ? '[--header-inset:0px]' : ''}`}
      >
        <SideNav />
        <div className="relative flex min-h-0 flex-1 flex-col print:block">
          {kept.current && (
            <PageArea onScroll={rememberScroll} className={pageClass} behind={!home}>
              <ErrorBoundary path={path}>
                <Slide />
                <Router hook={useHomePath} searchHook={useHomeSearch}>
                  <Collection />
                </Router>
              </ErrorBoundary>
            </PageArea>
          )}
          {!home && (
            <PageArea onScroll={rememberScroll} className={pageClass} over={kept.current}>
              {children}
            </PageArea>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+var(--status-lift,0px))] z-30 space-y-2 print:hidden">
            <Toaster />
            <GuestPicks />
            <SideTimer />
            <StatusBar />
          </div>
        </div>
        <BottomNav />
      </div>
    </div>
  )
}
