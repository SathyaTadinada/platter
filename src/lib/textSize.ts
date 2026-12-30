// iPhones have a text size setting that web pages only see through the -apple-system-body font, which is
// 17px at the usual size. Everything here is sized in rem, so scaling the page's own size follows it.
// Never below the usual size, since iOS zooms in on fields with text under 16px, and never so big
// that headers stop fitting.
const USUAL = 17
const MOST = 1.35 // the end of the regular slider, before the accessibility sizes

export const textScale = (body: number) => (body > 0 ? Math.min(MOST, Math.max(1, body / USUAL)) : 1)

export function applyTextSize() {
  // Macs know the font too, but there it's always 13px
  if (!navigator.maxTouchPoints || !CSS.supports('font', '-apple-system-body')) return
  const probe = document.createElement('span')
  probe.style.font = '-apple-system-body'
  document.body.append(probe)
  const scale = textScale(parseFloat(getComputedStyle(probe).fontSize))
  probe.remove()
  document.documentElement.style.fontSize = scale === 1 ? '' : `${scale * 100}%`
}

// It's changed in Settings or Control Center, so look again on coming back
export function watchTextSize() {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && applyTextSize())
}
