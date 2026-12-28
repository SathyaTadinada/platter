import { Check, ImageUp, ScanBarcode } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'wouter'
import { InstallHint } from '../components/InstallHint'
import { Button, buttonClass, Notice, Screen, Segmented } from '../components/ui'
import { useQueue } from '../hooks/queue'
import { enqueueBarcode } from '../lib/queue'
import { useScanner } from '../scanner/useScanner'
import { FieldNudge } from './FieldNudge'
import { replaceAddress } from '../lib/nav'
import { readChoice, writePref } from '../lib/prefs'
import { addToShopList, clearShopList, shopList } from '../lib/shop'
import { ShopList } from './scan/ShopList'
import { LastScanned } from './scan/LastScanned'
import { ManualBarcode } from './scan/ManualBarcode'
import { CameraButtons, StillImage, type Still } from './scan/Viewfinder'

// The camera only starts after an explicit tap, then stays on for the rest of
// the session so "Scan next" goes straight back to scanning.
let cameraWanted = false

type Mode = 'single' | 'batch' | 'play' | 'shop'

// what each mode is called, and its typed-barcode button on phones and on wider screens
const MODES: { value: Mode; label: string; button: string; wideButton: string }[] = [
  { value: 'single', label: 'Lookup', button: 'Look up', wideButton: 'Look it up' },
  { value: 'batch', label: 'Batch', button: 'Add', wideButton: 'Add to batch' },
  { value: 'play', label: 'Play', button: 'Find', wideButton: 'Find my copy' },
  { value: 'shop', label: 'Shop', button: 'Check', wideButton: 'Check it' },
]
const modeOf = (m: Mode) => MODES.find((o) => o.value === m)!

// on phones the camera takes whatever height is left in the scrolling area (100cqh) after what's
// under it, which differs by mode, so the page fits without scrolling
const CAMERA_HEIGHT: Record<Mode, string> = {
  single: 'max-h-[calc(100cqh-17.5rem-var(--header-inset,env(safe-area-inset-top)))]',
  batch: 'max-h-[calc(100cqh-21.5rem-var(--header-inset,env(safe-area-inset-top)))]',
  play: 'max-h-[calc(100cqh-17.5rem-var(--header-inset,env(safe-area-inset-top)))]',
  shop: 'max-h-[calc(100cqh-24rem-var(--header-inset,env(safe-area-inset-top)))]',
}

const BLOCKED: Record<'denied' | 'unavailable' | 'error', string> = {
  denied: 'Camera access is blocked. Allow it in your browser settings, or use a photo or type the barcode.',
  error: 'The scanner stopped. Reload the page or type the barcode.',
  unavailable: 'No camera found. Use a photo or type the barcode.',
}

// Tailwind's lg breakpoint, where the page splits into two columns
const wideQuery = '(min-width: 64rem)'
const subscribeWide = (onChange: () => void) => {
  const m = matchMedia(wideQuery)
  m.addEventListener('change', onChange)
  return () => m.removeEventListener('change', onChange)
}
const useWide = () => useSyncExternalStore(subscribeWide, () => matchMedia(wideQuery).matches)
const MODE_KEY = 'platter.scanMode'

function loadMode(): Mode {
  const asked = MODES.find((m) => m.value === new URLSearchParams(location.search).get('mode'))
  return (
    asked?.value ??
    readChoice<Mode>(
      MODE_KEY,
      MODES.map((m) => m.value),
      'single',
    )
  )
}

export function Scan() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [, navigate] = useLocation()
  const [on, setOn] = useState(cameraWanted)
  const [still, setStill] = useState<Still | null>(null)
  const [mode, setMode] = useState<Mode>(loadMode)
  const [flash, setFlash] = useState<string | null>(null)
  const [shop, setShop] = useState(shopList)
  const wide = useWide()
  const { kick } = useQueue()

  // batch and shop modes: queue it or check it, show a quick confirmation, keep scanning
  const onCode = useCallback(
    (code: string, source: 'scan' | 'typed' = 'scan') => {
      // scan: the record found can offer the camera again once it's added
      if (mode === 'single') return navigate(`/results?barcode=${code}&scan=1`)
      if (mode === 'play') return navigate(`/play?barcode=${code}`)
      if (mode === 'shop') setShop(addToShopList(code))
      else enqueueBarcode(code, source).then(kick)
      setFlash(code)
      setStill(null)
    },
    [mode, navigate, kick],
  )
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 1500)
    return () => clearTimeout(t)
  }, [flash])
  const scanner = useScanner(videoRef, onCode, on, mode === 'batch' || mode === 'shop')

  function switchMode(m: Mode) {
    setMode(m)
    writePref(MODE_KEY, m)
    // the address can ask for a mode, which would win over this one on coming back
    if (location.search) replaceAddress('/scan')
  }
  const { state } = scanner

  const stillUrl = still?.url
  useEffect(() => () => void (stillUrl && URL.revokeObjectURL(stillUrl)), [stillUrl])

  const start = () => {
    cameraWanted = true
    setOn(true)
  }

  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])
  async function readStill(image: Blob) {
    setStill({ url: URL.createObjectURL(image), status: 'reading' })
    try {
      const { decodeImage } = await import('../scanner/zxing')
      const code = await decodeImage(image)
      if (gone.current) return
      if (code) return onCode(code, 'scan')
    } catch {
      // fall through to the failed state
    }
    setStill((s) => s && { ...s, status: 'failed' })
  }

  // Grabs the current frame at full resolution; slower to read than the live
  // scan but tries harder (rotation, both binarizers)
  function shutter() {
    const v = videoRef.current
    if (!v?.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = v.videoWidth
    canvas.height = v.videoHeight
    canvas.getContext('2d')!.drawImage(v, 0, 0)
    canvas.toBlob((b) => b && readStill(b), 'image/jpeg', 0.92)
  }

  const blocked = state === 'denied' || state === 'unavailable' || state === 'error'
  const live = state === 'scanning' && !still

  const chooseButton = (
    <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()}>
      <ImageUp size={20} aria-hidden />
      Choose a photo
    </Button>
  )

  const shopPanel = (
    <ShopList
      list={shop}
      onClear={() => {
        clearShopList()
        setShop([])
      }}
    />
  )

  const modeSwitch = <Segmented label="Scan mode" className="lg:max-w-[30rem]" value={mode} onChange={switchMode} options={MODES} />

  return (
    <Screen title="Scan" width="wide" toolbar={modeSwitch}>
      {/* no `capture` attribute, so phones offer camera, photo library, and files */}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) readStill(f)
          e.target.value = ''
        }}
      />
      <div className="lg:grid lg:grid-cols-[minmax(0,26rem)_1fr] lg:gap-8">
        <div>
          {/* dark while there's a picture in it; otherwise it follows the theme */}
          <div
            className={`relative mx-auto aspect-[4/5] min-h-40 w-full overflow-hidden rounded-3xl lg:aspect-[3/4] lg:max-h-none ${CAMERA_HEIGHT[mode]} ${
              on || still ? 'bg-stone-900' : 'bg-stone-200 dark:bg-stone-900'
            }`}
          >
            <video ref={videoRef} playsInline muted autoPlay className={`size-full object-cover ${on ? '' : 'hidden'}`} />

            {!on && !still && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center text-stone-600 dark:text-stone-300">
                <ScanBarcode size={48} aria-hidden />
                <p className="text-sm">Point the camera at the barcode</p>
                <button
                  type="button"
                  onClick={start}
                  className={buttonClass('primary', 'bg-accent! text-accent-fg! hover:bg-accent/90! active:bg-accent/80!')}
                >
                  Start camera
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="-my-2.5 inline-flex min-h-10 items-center gap-1.5 text-sm font-medium underline-offset-2 hover:underline lg:hidden"
                >
                  <ImageUp size={16} aria-hidden />
                  Or choose a photo
                </button>
              </div>
            )}

            {live && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-1/2 w-[90%] rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]" />
              </div>
            )}
            {on && state === 'starting' && (
              <p className="absolute inset-0 flex items-center justify-center text-stone-300">Starting camera…</p>
            )}

            {flash && (
              <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3" role="status">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-lg">
                  <Check size={16} aria-hidden />
                  {mode === 'shop' ? `Checking ${flash}` : `Added ${flash} to the batch`}
                </span>
              </div>
            )}

            {still && <StillImage still={still} onClose={() => setStill(null)} closeLabel={on ? 'Back to camera' : 'OK'} />}

            {live && <CameraButtons scanner={scanner} onShutter={shutter} />}

            {blocked && !still && (
              <div className="absolute inset-0 flex items-center p-4">
                <Notice tone="warn">{BLOCKED[state]}</Notice>
              </div>
            )}
          </div>
          {live && scanner.currentLabel && scanner.cameras.length > 1 && (
            <p className="mt-2 text-center text-xs text-stone-500">{scanner.currentLabel}</p>
          )}

          {mode === 'batch' && <LastScanned />}

          {mode === 'shop' && !wide && shopPanel}

          <div className="mt-4 lg:hidden">
            <ManualBarcode label="Or type a barcode" button={modeOf(mode).button} onSubmit={(c) => onCode(c, 'typed')} inline />
          </div>
        </div>

        <div className="mt-6 space-y-4 lg:mt-0">
          <div className="hidden space-y-4 lg:block">
            <ManualBarcode label="Or type the barcode number" button={modeOf(mode).wideButton} onSubmit={(c) => onCode(c, 'typed')} />
            {chooseButton}
          </div>
          {mode === 'shop' && wide && shopPanel}
          <InstallHint />
          <FieldNudge />
        </div>
      </div>
    </Screen>
  )
}
