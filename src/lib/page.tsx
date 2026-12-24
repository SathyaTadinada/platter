import { lazy, useState, type ComponentType } from 'react'

const loads: (() => Promise<unknown>)[] = []

// A page whose code loads the first time it's needed, or ahead of that with loadPages. Once it's
// here it renders straight away; React's lazy alone would still show the spinner for a moment.
export function page<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let ready: ComponentType<P> | undefined
  const get = async () => ({ default: (ready ??= await load()) })
  const Later = lazy(get) as unknown as ComponentType<P>
  loads.push(get)
  return function Page(props: P) {
    // picked once, so a page that's showing isn't swapped for itself
    const [Now] = useState<ComponentType<P>>(() => ready ?? Later)
    return <Now {...props} />
  }
}

// Gets the rest one at a time, so opening them later doesn't wait. Stops if one won't load.
export async function loadPages() {
  if (!navigator.onLine) return
  try {
    for (const load of loads) await load()
  } catch {
    // each still loads when it's opened
  }
}
