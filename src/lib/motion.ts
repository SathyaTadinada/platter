// Whether to skip animations: the device asks for less motion, or there's no screen to show it on (tests)
export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

// A record's page fades and slides in when it's tapped open. The scrolling area itself moves, so
// the tab bar stays put and the page can fill in while it arrives.
export function slideIn(el: HTMLElement) {
  if (still()) return
  el.animate([{ opacity: 0, transform: 'translateX(1.5rem)' }, {}], { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
}

// Pop-ups close by unmounting, which takes them off the screen at once. This leaves a copy behind
// that plays the closing animation (dialog[data-leaving] in index.css) and then goes. It's a
// popover rather than a dialog, so the page underneath can be used right away.
export function leaveCopy(d: HTMLDialogElement, scrolls: [number, number][]) {
  if (still() || !d.showPopover) return
  const copy = d.cloneNode(true) as HTMLDialogElement
  copy.removeAttribute('open')
  copy.setAttribute('popover', 'manual')
  copy.setAttribute('data-leaving', '')
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  document.body.append(copy)
  copy.showPopover()
  const parts = copy.querySelectorAll('*')
  for (const [i, top] of scrolls) parts[i].scrollTop = top
  setTimeout(() => copy.remove(), 200)
}
