// Safari on iPhones and iPads fills the space behind the clock with the color at the top of the
// page, and a dialog's backdrop doesn't count, so it stayed bright over a dimmed page. It does
// look at a fixed element inside the open dialog, so this puts a strip there in the dimmed color.
// Found by trying it (iOS 27): a thinner strip, one that taps pass through, or a color that isn't
// plain rgb() is ignored. The dialog around it can't move, or the strip would too, which is why
// only its panel does.
const DIM = 0.45 // the same as dialog::backdrop in index.css

// a color with the dimming over it, as rgb()
function dimmed(color: string, by: number) {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!c) return null
  // whatever shows through a slightly clear header is close to its own color
  for (let i = 0; i < 4; i++) {
    c.fillStyle = color
    c.fillRect(0, 0, 1, 1)
  }
  c.fillStyle = `rgb(0 0 0 / ${by})`
  c.fillRect(0, 0, 1, 1)
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

function makeStrip(background: string) {
  const strip = document.createElement('div')
  strip.dataset.statusBar = ''
  strip.setAttribute('aria-hidden', 'true')
  Object.assign(strip.style, { position: 'fixed', top: '0', left: '0', right: '0', height: '12px', background })
  // unseen, so it doesn't cover the page's top edge; Safari still reads its color
  strip.style.setProperty('-webkit-mask-image', 'linear-gradient(transparent, transparent)')
  return strip
}

function pageColor() {
  return document
    .elementsFromPoint(innerWidth / 2, 1)
    .map((el) => getComputedStyle(el).backgroundColor)
    .find((c) => c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent')
}

const iOS = () => typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none')

export function dimStatusBar(dialog: HTMLDialogElement) {
  if (!iOS()) return
  const top = pageColor()
  const background = top && dimmed(top, DIM)
  if (background) dialog.append(makeStrip(background))
}

// Safari keeps the last color it read, so once a dialog is gone it's shown the page's own for a
// moment. It only looks at what's in front, so the copy that plays the closing animation needs a
// strip too (returned), or the clock would stay dark until that's gone.
export function resetStatusBar() {
  if (!iOS()) return
  const top = pageColor()
  const background = top && dimmed(top, 0)
  if (!background) return
  const strip = makeStrip(background)
  document.body.append(strip)
  setTimeout(() => strip.remove(), 500)
  return makeStrip(background)
}
