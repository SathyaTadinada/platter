import { LOGO, qr } from './qr'

// The guest code to print or save: 4 × 6 in, the size of a photo, at 300 dots to the inch
export const CODE_CARD = { width: 1200, height: 1800 }
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

// Always dark on white, to scan well and save ink
export function drawCodeCard(canvas: HTMLCanvasElement, link: string, accent: string) {
  const { width: W, height: H } = CODE_CARD
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)

  ctx.textAlign = 'center'
  ctx.fillStyle = '#1c1917'
  ctx.font = `700 120px ${FONT}`
  ctx.fillText('Pick a record', W / 2, 330)
  ctx.fillStyle = '#57534e'
  ctx.font = `400 50px ${FONT}`
  ctx.fillText('Scan to look through them', W / 2, 1500)
  ctx.fillText('and ask for one', W / 2, 1566)

  const grid = qr(link)
  if (!grid) return
  const n = grid.length
  const size = Math.floor(880 / n) // whole dots, so the edges are sharp
  const left = Math.round((W - n * size) / 2)
  const top = 460
  const middle = (n - LOGO) / 2
  const covered = (i: number) => i >= middle && i < middle + LOGO
  ctx.fillStyle = '#000'
  grid.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on && !(covered(x) && covered(y))) ctx.fillRect(left + x * size, top + y * size, size, size)
    }),
  )

  // the logo, as lucide's disc-3 draws it on a 24 × 24 grid
  ctx.translate(left + (middle + 0.5) * size, top + (middle + 0.5) * size)
  ctx.scale(((LOGO - 1) * size) / 24, ((LOGO - 1) * size) / 24)
  ctx.strokeStyle = accent
  ctx.lineWidth = 2.25
  ctx.lineCap = 'round'
  for (const d of [
    'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0',
    'M14 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0',
    'M6 12c0-1.7.7-3.2 1.8-4.2',
    'M18 12c0 1.7-.7 3.2-1.8 4.2',
  ]) {
    ctx.stroke(new Path2D(d))
  }
}
