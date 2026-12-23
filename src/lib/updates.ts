import { backgroundHeld } from './task'

// A new version is ready as soon as it's deployed, but the page showing is still the old one. It
// reloads when someone comes back after a while away, never while they're using it: not with
// something typed on the page, a sheet open, or records being added.
const AWAY = 5 * 60_000

let ready = false
let hiddenAt: number | null = document.visibilityState === 'hidden' ? Date.now() : null
let typedOn = ''

const busy = () => typedOn === location.pathname || document.querySelector('dialog[open]') !== null || backgroundHeld()

export function watchForReload(reload = () => location.reload()) {
  document.addEventListener('input', () => (typedOn = location.pathname), true)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }
    const away = hiddenAt === null ? 0 : Date.now() - hiddenAt
    hiddenAt = null
    if (ready && away >= AWAY && !busy()) reload()
  })
}

export const updateReady = () => {
  ready = true
}
