import type { Track } from '../api/discogs/types'
import { prefListeners, readPref, removePref, writePref } from './prefs'
import { sidesOf } from './sides'
import { recordSeconds } from './stylus'

// How long the side that's on has left, going by its tracks' lengths. For a device left open by the
// turntable, so it's set on each one.
const ON = 'platter.sideTimer'
const NOW = 'platter.side'

export type SideTimer = { play: string; at: number; sides: { side: string; seconds: number }[] } // the first is on, since at

export const sideTimerOn = () => readPref(ON) === 'on'
export function setSideTimer(on: boolean) {
  if (on) return writePref(ON, 'on')
  removePref(ON)
  stopSide()
}

// The sides to time, or none when Discogs doesn't have every length: a guess would say to flip too soon
export function timedSides(tracklist: Track[] = [], played?: string[]): SideTimer['sides'] {
  const sides = (played ?? sidesOf(tracklist)).map((side) => ({ side, ...recordSeconds(tracklist, [side]) }))
  return sides.some((s) => s.estimated || !s.seconds) ? [] : sides.map(({ side, seconds }) => ({ side, seconds }))
}

export function startSides(play: string, sides: SideTimer['sides'], at: number) {
  if (sides.length) writePref(NOW, JSON.stringify({ play, at, sides } satisfies SideTimer))
  else stopSide()
}

export const stopSide = () => removePref(NOW)
// only if it's for this play, when that's undone
export const stopSideOf = (play?: string) => play && parseSide(sideNow())?.play === play && stopSide()

// Turned over: the next side starts now
export const flip = (t: SideTimer, at = Date.now()) => startSides(t.play, t.sides.slice(1), at)

// One forgotten about goes by itself
const STALE = 30 * 60

export function sideStatus(t: SideTimer, now = Date.now()): { side: string; left: number; next?: string } | undefined {
  const [on, next] = t.sides
  const left = on.seconds - (now - t.at) / 1000
  return left < -STALE ? undefined : { side: on.side, left: Math.max(0, left), next: next?.side }
}

export const sideNow = () => readPref(NOW)
export function parseSide(saved: string | null): SideTimer | undefined {
  try {
    const t = saved ? (JSON.parse(saved) as SideTimer) : undefined
    return t?.sides?.length ? t : undefined
  } catch {
    return undefined
  }
}

export function subscribeSide(fn: () => void) {
  const l = (key: string) => (key === NOW || key === ON) && fn()
  prefListeners.add(l)
  return () => {
    prefListeners.delete(l)
  }
}
