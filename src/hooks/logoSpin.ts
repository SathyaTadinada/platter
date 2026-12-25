import { useRef, useState } from 'react'

// The logo is a record, so it plays while it's pointed at, at 33⅓ rpm (a turn every 1.8 s). It finishes
// the turn it's on rather than snapping back. Reduced motion keeps it still.
export function useLogoSpin() {
  const [spinning, setSpinning] = useState(false)
  const over = useRef(false)
  return {
    hover: {
      onPointerEnter: () => {
        over.current = true
        setSpinning(true)
      },
      onPointerLeave: () => void (over.current = false),
    },
    disc: {
      className: `text-accent ${spinning ? 'animate-[spin_1.8s_linear_infinite]' : ''}`,
      onAnimationIteration: () => over.current || setSpinning(false),
    },
  }
}
