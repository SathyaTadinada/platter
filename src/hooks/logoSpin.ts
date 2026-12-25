import { useCallback, useRef } from 'react'
import { clock, spinner, type Spinner } from '../lib/spin'

// The logo is a record, so it plays while it's pointed at, but not for a pointer on its way past
const REST = 0.15

export function useLogoSpin() {
  const spin = useRef<Spinner>(undefined)
  const ref = useCallback((el: SVGSVGElement | null) => void (spin.current = el ? spinner(el) : undefined), [])
  return {
    hover: {
      onPointerEnter: () => spin.current?.start(clock() + REST),
      onPointerLeave: () => spin.current?.stop(),
    },
    disc: { ref, className: 'text-accent' },
  }
}
