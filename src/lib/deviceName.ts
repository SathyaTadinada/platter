// What this browser calls itself in the account's device list, like "Safari on iPhone" or "iPhone app",
// and what sort of thing it's running on, which picks the icon and survives a rename

import type { DeviceKind } from '../../worker/devices'

export type { DeviceKind }

export function deviceKind(ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1): DeviceKind {
  if (/iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua))) return 'phone'
  if (/iPad|Tablet/.test(ua) || /Android/.test(ua) || (/Macintosh/.test(ua) && touch)) return 'tablet'
  return 'computer'
}

// Opened from the Home Screen or as an installed app
export const isInstalled = () =>
  (navigator as { standalone?: boolean }).standalone === true ||
  (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)

// The app from the Home Screen has its own storage, so it's a device apart from the browser it came from
export function deviceName(ua = navigator.userAgent, touch = navigator.maxTouchPoints > 1, installed = isInstalled()): string {
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /Firefox|FxiOS/.test(ua)
      ? 'Firefox'
      : /OPR\/|Opera/.test(ua)
        ? 'Opera'
        : /SamsungBrowser/.test(ua)
          ? 'Samsung Internet'
          : /CriOS|Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser'
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) // iPads ask for desktop sites as a Mac
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /CrOS/.test(ua)
          ? 'ChromeOS'
          : /Macintosh|Mac OS X/.test(ua)
            ? 'Mac'
            : /Windows/.test(ua)
              ? 'Windows'
              : /Linux/.test(ua)
                ? 'Linux'
                : null
  if (os && installed) return `${os} app`
  return os ? `${browser} on ${os}` : browser
}
