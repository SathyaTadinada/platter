import { useRef } from 'react'
import { still } from '../lib/motion'

// The logo is a record, so it plays while it's pointed at: up to 33⅓ rpm over a quarter turn, and once the
// pointer leaves, on until it can slow over its last half turn and stop where it started. Reduced motion
// keeps it still.
const SPEED = 200 // degrees a second, which is 33⅓ rpm
const UP = 90
const DOWN = 180
// speeding up or slowing down evenly takes twice as long as the same distance at full speed
const UP_TIME = (2 * UP) / SPEED
const DOWN_TIME = (2 * DOWN) / SPEED
const EASE_IN = 'cubic-bezier(0.3333, 0, 0.6667, 0.3333)'
const EASE_OUT = 'cubic-bezier(0.3333, 0.6667, 0.6667, 1)'

// A spin from one angle to another, or on and on
type Spin = { from: number; to: number }
const slowsAt = ({ from, to }: Spin) => UP_TIME + (to - DOWN - from - UP) / SPEED

function angleAt(spin: Spin, t: number): number {
  if (t < UP_TIME) return spin.from + UP * (t / UP_TIME) ** 2
  const slowing = (t - slowsAt(spin)) / DOWN_TIME
  if (slowing <= 0) return spin.from + UP + SPEED * (t - UP_TIME)
  return spin.to - DOWN * Math.max(0, 1 - slowing) ** 2
}

// The pointer left: the same spin so far, ending upright at the first turn with room to slow down
const ending = (spin: Spin, t: number): Spin => ({
  ...spin,
  to: Math.ceil((Math.max(angleAt(spin, t), spin.from + UP) + DOWN) / 360) * 360,
})

// The pointer is back: on from the same angle at the same speed
function resumed(spin: Spin, t: number): { spin: Spin; t: number } {
  const slowing = (t - slowsAt(spin)) / DOWN_TIME
  if (slowing <= 0) return { spin: { ...spin, to: Infinity }, t }
  const speed = Math.max(0, 1 - slowing) // as part of full speed
  return { spin: { from: angleAt(spin, t) - UP * speed ** 2, to: Infinity }, t: UP_TIME * speed }
}

const HOUR = 3600

export function useLogoSpin() {
  const disc = useRef<SVGSVGElement>(null)
  const now = useRef<{ spin: Spin; animation: Animation } | null>(null)

  function play(spin: Spin, t: number) {
    now.current?.animation.cancel()
    const slows = spin.to === Infinity ? HOUR : slowsAt(spin)
    const ends = spin.to === Infinity ? HOUR : slows + DOWN_TIME
    const at = (angle: number, time: number, easing = 'linear') => ({ rotate: `${angle}deg`, offset: time / ends, easing })
    const animation = disc.current!.animate(
      [
        at(spin.from, 0, EASE_IN),
        at(spin.from + UP, UP_TIME),
        at(angleAt(spin, slows), slows, EASE_OUT),
        ...(spin.to === Infinity ? [] : [at(spin.to, ends)]),
      ],
      ends * 1000,
    )
    // by the page's clock rather than currentTime, which would hold it still for a frame
    animation.startTime = Number(document.timeline.currentTime) - t * 1000
    animation.onfinish = () => (now.current = null)
    now.current = { spin, animation }
  }
  const time = () => Number(now.current!.animation.currentTime) / 1000

  return {
    hover: {
      onPointerEnter: () => {
        if (still() || !disc.current) return
        const next = now.current ? resumed(now.current.spin, time()) : { spin: { from: 0, to: Infinity }, t: 0 }
        play(next.spin, next.t)
      },
      onPointerLeave: () => {
        if (now.current && disc.current) play(ending(now.current.spin, time()), time())
      },
    },
    disc: { ref: disc, className: 'text-accent' },
  }
}
