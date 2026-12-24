import { Disc3 } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { buttonClass, Spinner } from './components/ui'
import { Link, Redirect, Route, Switch, useLocation, useSearch } from 'wouter'
import { loadSession } from './auth/auth'
import { finishOAuth } from './auth/oauthFlow'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BottomNav, SideNav } from './components/Nav'
import { StatusBar } from './components/StatusBar'
import { toast, Toaster } from './components/Toaster'
import { SignInAgain } from './components/SignInAgain'
import { pruneCache } from './db/cache'
import type { Session } from './db/db'
import { useSignOut } from './hooks/signOut'
import { CloudProvider } from './hooks/cloud'
import { SessionProvider, useSession } from './hooks/session'
import { QueueProvider } from './hooks/queue'
import { SyncProvider } from './hooks/sync'
import { usePlayFields, useTrimPlays } from './hooks/plays'
import { setPlayFields } from './lib/plays'
import { useNewRecordPrices } from './hooks/prices'
import { slideIn } from './lib/motion'
import { direction, rememberScroll, savedScroll, trackLocation } from './lib/nav'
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
const About = lazy(() => import('./screens/About').then((m) => ({ default: m.About })))
const Crates = lazy(() => import('./screens/Crates').then((m) => ({ default: m.Crates })))
const Import = lazy(() => import('./screens/Import').then((m) => ({ default: m.Import })))
const Account = lazy(() => import('./screens/Account').then((m) => ({ default: m.Account })))
const Admin = lazy(() => import('./screens/Admin').then((m) => ({ default: m.Admin })))
const Following = lazy(() => import('./screens/Following').then((m) => ({ default: m.Following })))
const Profile = lazy(() => import('./screens/Profile').then((m) => ({ default: m.Profile })))
const ProfilePeople = lazy(() => import('./screens/profile/People').then((m) => ({ default: m.ProfilePeople })))
const VisitorRelease = lazy(() => import('./screens/release/Visitor').then((m) => ({ default: m.VisitorRelease })))
const Setup = lazy(() => import('./screens/Setup').then((m) => ({ default: m.Setup })))
const ListenBrainz = lazy(() => import('./screens/ListenBrainz').then((m) => ({ default: m.ListenBrainz })))
const Lastfm = lazy(() => import('./screens/Lastfm').then((m) => ({ default: m.Lastfm })))
const NowPlaying = lazy(() => import('./screens/NowPlaying').then((m) => ({ default: m.NowPlaying })))
const Stats = lazy(() => import('./screens/Stats').then((m) => ({ default: m.Stats })))
const Report = lazy(() => import('./screens/Report').then((m) => ({ default: m.Report })))
const YourYear = lazy(() => import('./screens/YourYear').then((m) => ({ default: m.YourYear })))
const Wantlist = lazy(() => import('./screens/Wantlist').then((m) => ({ default: m.Wantlist })))
const Connections = lazy(() => import('./screens/account/Connections').then((m) => ({ default: m.Connections })))

type Boot = { state: 'loading' } | { state: 'ready'; session: Session | null; error?: string }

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
    booting.then(setBoot)
  }, [])
  return boot
}

export default function App() {
  const boot = useBoot()
  if (boot.state === 'loading') return <Spinner label="Opening Platter" />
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
          {/* a record opened from someone's profile, read-only */}
          <Route path="/release/:id">
            {(p) => (
              <CloudProvider>
                <Visitor>
                  <VisitorRelease id={p.id!} />
                </Visitor>
              </CloudProvider>
            )}
          </Route>
          {/* a profile is for anyone with the link, signed in or not */}
          <Route path="/u/:username/people">
            {(p) => (
              <CloudProvider>
                <Visitor>
                  <ProfilePeople username={p.username!} />
                </Visitor>
              </CloudProvider>
            )}
          </Route>
          <Route path="/u/:username">
            {(p) => (
              <CloudProvider>
                <Visitor>
                  <Profile key={p.username} username={p.username!} />
                </Visitor>
              </CloudProvider>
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
        <QueueProvider>
          <Shell>
            <ErrorBoundary path={path}>
              <Suspense fallback={<Spinner />}>
                <Switch>
                  <Route path="/" component={Collection} />
                  <Route path="/collection/:id">{(p) => <Record id={p.id} />}</Route>
                  <Route path="/release/:id">{(p) => <Release id={p.id} />}</Route>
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
                  <Route path="/value" component={Stats} />
                  <Route path="/about" component={About} />
                  {/* an address that isn't a page goes home, so the bar doesn't keep saying it */}
                  <Route>
                    <Redirect to="/" replace />
                  </Route>
                </Switch>
              </Suspense>
            </ErrorBoundary>
          </Shell>
        </QueueProvider>
      </CloudProvider>
    </SyncProvider>
  )
}

// Pages slide in when opened and back out with the Back button. Tabs switch at once, and phones
// already animate their own swipe back.
function useSlide(scroller: RefObject<HTMLElement | null>, path: string) {
  useLayoutEffect(() => {
    const way = direction(path)
    if (scroller.current && way) slideIn(scroller.current, way)
  }, [path])
}

// Around a profile opened from a shared link by someone without Platter: the app's name, and a
// way in, where the tabs would be
function Visitor({ children }: { children: ReactNode }) {
  const [path] = useLocation()
  const scroller = useRef<HTMLElement>(null)
  useSlide(scroller, path)
  return (
    <div className="fixed inset-0 flex flex-col">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-stone-200 bg-white px-4 pt-[env(safe-area-inset-top)] dark:border-stone-800 dark:bg-stone-950">
        <Link href="/" className="flex min-h-14 items-center gap-2 text-xl font-bold tracking-tight">
          <Disc3 size={26} className="text-accent" aria-hidden />
          Platter
        </Link>
        <Link href="/" className={buttonClass('primary', 'min-h-9 px-4 text-sm')}>
          Try Platter
        </Link>
      </header>
      <main ref={scroller} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size]">
        {children}
      </main>
    </div>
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

// Pinned to the screen edges rather than sized with 100dvh, which installed iOS apps get
// wrong at launch. Only the middle scrolls, so the header and tab bar stay put.
function Shell({ children }: { children: ReactNode }) {
  useNewRecordPrices()
  useTrimPlays()
  // a profile's Stats counts plays the way the Stats page does, which needs the Discogs fields
  const playIds = usePlayFields()
  useEffect(() => setPlayFields(playIds), [playIds])
  const { session } = useSession()
  const [path] = useLocation()
  const scroller = useRef<HTMLElement>(null)
  useSlide(scroller, path)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const target = savedScroll()
    el.scrollTo(0, 0)
    if (!target) return
    // the page may still be loading its content; keep trying for a moment
    const until = Date.now() + 1000
    let frame = 0
    const tick = () => {
      el.scrollTo(0, target)
      if (Math.abs(el.scrollTop - target) > 1 && Date.now() < until) frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [path])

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
          <main
            ref={scroller}
            onScroll={(e) => rememberScroll(e.currentTarget.scrollTop)}
            // the gutter keeps room for a scroll bar that's always shown, so pages don't shift sideways
            // when they grow tall enough to scroll (Collection and Stats, once they load)
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain [container-type:size] [scrollbar-gutter:stable] print:overflow-visible print:[container-type:normal]"
          >
            {children}
          </main>
          <div className="pointer-events-none absolute inset-x-0 bottom-[calc(0.75rem+var(--status-lift,0px))] z-30 space-y-2 print:hidden">
            <Toaster />
            <StatusBar />
          </div>
        </div>
        <BottomNav />
      </div>
    </div>
  )
}
