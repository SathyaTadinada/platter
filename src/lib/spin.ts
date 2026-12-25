import { still } from './motion'

// How a record turns, for the logo and for covers that are loading: up to 33⅓ rpm over a quarter turn, and
// when it's done, on until it can slow over its last half turn and stop where it started.
const SPEED = 200 // degrees a second, which is 33⅓ rpm
const TURN = 360 / SPEED
const UP = 90
const DOWN = 180
// speeding up or slowing down evenly takes twice as long as the same distance at full speed
const UP_TIME = (2 * UP) / SPEED
const DOWN_TIME = (2 * DOWN) / SPEED
const EASE_IN = 'cubic-bezier(0.3333, 0, 0.6667, 0.3333)'
const EASE_OUT = 'cubic-bezier(0.3333, 0.6667, 0.6667, 1)'
const HOUR = 3600

// A spin from one angle to another, or on and on. Times are in seconds.
type Spin = { from: number; to: number }
const slowsAt = ({ from, to }: Spin) => UP_TIME + (to - DOWN - from - UP) / SPEED

function angleAt(spin: Spin, t: number): number {
  if (t < UP_TIME) return spin.from + UP * (t / UP_TIME) ** 2
  const slowing = (t - slowsAt(spin)) / DOWN_TIME
  if (slowing <= 0) return spin.from + UP + SPEED * (t - UP_TIME)
  return spin.to - DOWN * Math.max(0, 1 - slowing) ** 2
}

// The same spin so far, ending upright at the first turn with room to slow down
const ending = (spin: Spin, t: number): Spin => ({
  ...spin,
  to: Math.ceil((Math.max(angleAt(spin, t), spin.from + UP) + DOWN) / 360) * 360,
})

// Picks up again from the same angle at the same speed
function resumed(spin: Spin, t: number): { spin: Spin; t: number } {
  const slowing = (t - slowsAt(spin)) / DOWN_TIME
  if (slowing <= 0) return { spin: { ...spin, to: Infinity }, t }
  const speed = Math.max(0, 1 - slowing) // as part of full speed
  return { spin: { from: angleAt(spin, t) - UP * speed ** 2, to: Infinity }, t: UP_TIME * speed }
}

export const clock = () => Number(document.timeline.currentTime) / 1000

export type Spinner = ReturnType<typeof spinner>

// Turns one icon. Reduced motion keeps it still.
export function spinner(el: Element) {
  let now: { spin: Spin; animation: Animation } | null = null
  const time = () => Number(now!.animation.currentTime) / 1000

  function play(spin: Spin, startedAt: number) {
    now?.animation.cancel()
    const slows = spin.to === Infinity ? HOUR : slowsAt(spin)
    const ends = spin.to === Infinity ? HOUR : slows + DOWN_TIME
    const at = (angle: number, time: number, easing = 'linear') => ({ rotate: `${angle}deg`, offset: time / ends, easing })
    const animation = el.animate(
      [
        at(spin.from, 0, EASE_IN),
        at(spin.from + UP, UP_TIME),
        at(angleAt(spin, slows), slows, EASE_OUT),
        ...(spin.to === Infinity ? [] : [at(spin.to, ends)]),
      ],
      ends * 1000,
    )
    // by the page's clock rather than currentTime, which would hold it still for a frame
    animation.startTime = startedAt * 1000
    animation.onfinish = () => (now = null)
    now = { spin, animation }
  }
  function cancel() {
    now?.animation.cancel()
    now = null
  }

  return {
    cancel,
    // from: when to start, if not right away
    start(from = clock()) {
      if (still()) return
      if (!now) return play({ from: 0, to: Infinity }, from)
      const next = resumed(now.spin, time())
      play(next.spin, clock() - next.t)
    },
    stop() {
      if (!now) return
      const t = time()
      if (t <= 0)
        cancel() // it was still waiting to start
      else play(ending(now.spin, t), clock() - t)
    },
  }
}

// Covers that are loading turn together. They wait first, so a quick load never moves, and one that
// comes along later starts as the rest come round.
const WAIT = 0.5
const together = new Set<Spinner>()
let first = 0

export function joinIn(s: Spinner) {
  const now = clock()
  if (!together.size) first = now + WAIT
  together.add(s)
  s.start(now < first ? first : first + Math.ceil((now + WAIT - first) / TURN) * TURN)
}

export const dropOut = (s: Spinner) => void together.delete(s)
