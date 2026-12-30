import type { Track } from '../api/discogs/types'
import { prefListeners, readPref, removePref, writePref } from './prefs'
import { sidesOf } from './sides'
import { recordSeconds } from './stylus'

// How long the side that's on has left, going by its tracks' lengths. For a device left open by the
// turntable, so it's set on each one.
const ON = 'platter.sideTimer'
const NOW = 'platter.side'

export type SideTimer = {
  play: string
  sides: { side: string; seconds: number }[]
  on: number // which of them is playing
  at: number // since when, moved when it's paused or corrected
  paused?: number // when it was
}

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

const save = (t: SideTimer) => writePref(NOW, JSON.stringify(t))

export function startSides(play: string, sides: SideTimer['sides'], at: number) {
  if (sides.length) save({ play, sides, on: 0, at })
  else stopSide()
}

export const stopSide = () => removePref(NOW)
// only if it's for this play, when that's undone
export const stopSideOf = (play?: string) => play && parseSide(sideNow())?.play === play && stopSide()

// Another side, or the same one over again, from the start
export const playSide = (t: SideTimer, on: number, at = Date.now()) => save({ play: t.play, sides: t.sides, on, at })

export const pauseSide = (t: SideTimer, now = Date.now()) => save({ ...t, paused: now })
export const resumeSide = (t: SideTimer, now = Date.now()) => save({ ...t, at: t.at + now - (t.paused ?? now), paused: undefined })

// For when the needle went down before or after the play was logged
export function correctSide(t: SideTimer, seconds: number, now = Date.now()) {
  const { left } = sideStatus(t, now) ?? { left: 0 }
  const length = t.sides[t.on].seconds
  const next = Math.min(length, Math.max(0, left + seconds))
  save({ ...t, at: (t.paused ?? now) - (length - next) * 1000 })
}

// One forgotten about goes by itself
const STALE = 30 * 60
const STALE_PAUSED = 6 * 60 * 60

export function sideStatus(t: SideTimer, now = Date.now()): { side: string; left: number; next?: string } | undefined {
  const { side, seconds } = t.sides[t.on]
  const left = seconds - ((t.paused ?? now) - t.at) / 1000
  if (left < -STALE || (t.paused && now - t.paused > STALE_PAUSED * 1000)) return undefined
  return { side, left: Math.max(0, left), next: t.sides[t.on + 1]?.side }
}

export const sideNow = () => readPref(NOW)
export function parseSide(saved: string | null): SideTimer | undefined {
  try {
    const t = saved ? (JSON.parse(saved) as SideTimer) : undefined
    return t?.sides?.[t.on] ? t : undefined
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
