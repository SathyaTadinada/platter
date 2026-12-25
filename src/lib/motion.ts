// Whether to skip animations: the device asks for less motion, or there's no screen to show it on (tests)
export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

// A page fades and slides in from the right when it's opened, and from the left on going back. The
// scrolling area itself moves, so the tab bar stays put and the page can fill in while it arrives. It
// goes further on wide screens, where the same distance is hard to notice. drawn: the page was kept, so it
// can start right away.
export function slideIn(el: HTMLElement, direction: 1 | -1, drawn = false) {
  if (still()) return
  const distance = matchMedia('(min-width: 40rem)').matches ? 3.5 : 1.5
  const slide = el.animate([{ opacity: drawn ? 0 : 0.01, transform: `translateX(${direction * distance}rem)` }, {}], {
    duration: 220,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  })
  if (drawn) return () => slide.cancel()
  // Drawing a page full of covers can take Safari longer than the slide lasts, and it would be over before
  // the page showed. So it waits where it starts until the page has been drawn, which needs it to be just
  // visible (hence 0.01).
  slide.pause()
  let gone = false
  requestAnimationFrame(() => requestAnimationFrame(() => gone || slide.play()))
  return () => {
    gone = true
    slide.cancel()
  }
}

// Pop-ups close by unmounting, which takes them off the screen at once. This leaves a copy behind
// that plays the closing animation (dialog[data-leaving] in index.css) and then goes. It's a
// popover rather than a dialog, so the page underneath can be used right away. strip: see resetStatusBar.
export function leaveCopy(d: HTMLDialogElement, scrolls: [number, number][], strip?: HTMLElement) {
  if (still() || !d.showPopover) return
  const copy = d.cloneNode(true) as HTMLDialogElement
  copy.removeAttribute('open')
  copy.setAttribute('popover', 'manual')
  copy.setAttribute('data-leaving', '')
  copy.setAttribute('aria-hidden', 'true')
  copy.style.pointerEvents = 'none'
  for (const c of copy.children) (c as HTMLElement).inert = true
  document.body.append(copy)
  copy.showPopover()
  const parts = copy.querySelectorAll('*')
  for (const [i, top] of scrolls) parts[i].scrollTop = top
  copy.querySelector('[data-status-bar]')?.remove()
  if (strip) {
    // Safari skips one that taps go through
    strip.style.pointerEvents = 'auto'
    copy.append(strip)
  }
  setTimeout(() => copy.remove(), 200)
}
