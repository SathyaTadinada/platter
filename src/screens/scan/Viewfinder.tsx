import { Flashlight, FlashlightOff, SwitchCamera } from 'lucide-react'
import { Button } from '../../components/ui'
import type { useScanner } from '../../scanner/useScanner'

// A photo being read, or a frame from the shutter
export type Still = { url: string; status: 'reading' | 'failed' }

export function StillImage({ still, onClose, closeLabel }: { still: Still; onClose: () => void; closeLabel: string }) {
  return (
    <div className="absolute inset-0 bg-stone-950">
      <img src={still.url} alt="" className="size-full object-contain" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/40 p-6 text-center text-white">
        {still.status === 'reading' ? (
          <>
            <span className="size-12 animate-spin rounded-full border-4 border-white/30 border-t-white" aria-hidden />
            <p className="font-medium">Reading barcode…</p>
          </>
        ) : (
          <>
            <p className="font-medium">Couldn’t find a barcode</p>
            <p className="text-sm text-white/80">Get closer so it fills the frame, or type it in.</p>
            <Button variant="secondary" onClick={onClose}>
              {closeLabel}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

// Over the live picture
export function CameraButtons({ scanner, onShutter }: { scanner: ReturnType<typeof useScanner>; onShutter: () => void }) {
  const { torch, zoom, cameras } = scanner
  return (
    <>
      <button
        type="button"
        onClick={onShutter}
        aria-label="Take photo"
        className="absolute bottom-4 left-1/2 size-16 -translate-x-1/2 rounded-full border-4 border-white bg-white/25 transition-colors active:scale-90 active:bg-white/60"
      />
      <div className="absolute right-3 bottom-5 flex items-center gap-2">
        {zoom.levels.length > 0 && (
          <button
            type="button"
            onClick={scanner.cycleZoom}
            aria-label="Zoom"
            className="min-w-11 rounded-full bg-black/55 px-2.5 py-2.5 text-sm font-semibold text-white"
          >
            {zoom.value}×
          </button>
        )}
        {cameras.length > 1 && (
          <button
            type="button"
            onClick={scanner.switchCamera}
            aria-label="Switch camera"
            className="rounded-full bg-black/55 p-2.5 text-white"
          >
            <SwitchCamera size={22} />
          </button>
        )}
      </div>
      {torch.supported && (
        <button
          type="button"
          onClick={scanner.toggleTorch}
          aria-pressed={torch.on}
          aria-label="Flashlight"
          className={`absolute bottom-5 left-3 rounded-full p-2.5 ${torch.on ? 'bg-accent text-accent-fg' : 'bg-black/55 text-white'}`}
        >
          {torch.on ? <Flashlight size={22} /> : <FlashlightOff size={22} />}
        </button>
      )}
    </>
  )
}
