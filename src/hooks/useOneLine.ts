import { useLayoutEffect, useRef, useState } from 'react'

// How many things fit on one line, leaving room for a button after them when they don't all. The ref goes
// on a hidden line with every one of them and then the button, inside the box they have to fit in.
export function useOneLine<T extends HTMLElement>(count: number) {
  const line = useRef<T>(null)
  const [fits, setFits] = useState(count)

  useLayoutEffect(() => {
    const el = line.current
    const box = el?.parentElement
    if (!el || !box) return
    const measure = () => {
      const room = Math.max(0, box.clientWidth - 1) // sizes here are rounded
      const ends = [...el.children].map((c) => (c as HTMLElement).offsetLeft + (c as HTMLElement).offsetWidth)
      const button = ends[count] - (ends[count - 1] ?? 0) // with the gap before it
      setFits(ends[count - 1] <= room ? count : Math.max(1, ends.slice(0, count).filter((end) => end + button <= room).length))
    }
    measure()
    // the line itself too, for when the text changes size
    const watch = new ResizeObserver(measure)
    watch.observe(box)
    watch.observe(el)
    return () => watch.disconnect()
  }, [count])

  return { line, fits }
}
