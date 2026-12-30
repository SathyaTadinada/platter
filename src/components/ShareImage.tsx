import { useEffect, useState } from 'react'
import { toast } from './Toaster'
import { Button, buttonClass } from './ui'

type Image = { url: string; file: File }

// A picture drawn for sharing or saving. draw: undefined while what goes on it loads.
export function useImage(draw: ((canvas: HTMLCanvasElement) => void) | undefined, name: string): Image | null {
  const [image, setImage] = useState<Image | null>(null)
  useEffect(() => {
    if (!draw) return
    const canvas = document.createElement('canvas')
    draw(canvas)
    let url = ''
    let gone = false
    canvas.toBlob((blob) => {
      if (!blob || gone) return
      url = URL.createObjectURL(blob)
      setImage({ url, file: new File([blob], `${name}.png`, { type: 'image/png' }) })
    }, 'image/png')
    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [draw, name])
  return image
}

// Share, where pictures can be, and Save image. For a row that wraps. quiet: beside a main button of its own.
export function ShareImage({ image, quiet }: { image: Image | null; quiet?: boolean }) {
  const canShare = Boolean(image && navigator.canShare?.({ files: [image.file] }))

  async function share() {
    if (!image) return
    try {
      await navigator.share({ files: [image.file] })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast('Couldn’t share that', { tone: 'error' })
    }
  }

  return (
    <>
      {canShare && (
        <Button variant={quiet ? 'secondary' : 'primary'} className="flex-auto" onClick={share}>
          Share
        </Button>
      )}
      <a
        href={image?.url}
        download={image?.file.name}
        aria-disabled={!image}
        className={buttonClass(canShare || quiet ? 'secondary' : 'primary', `flex-auto ${image ? '' : 'pointer-events-none opacity-40'}`)}
      >
        Save image
      </a>
    </>
  )
}
