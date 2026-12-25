// Runs a job in one tab at a time: the others wait their turn. Browsers only have locks on
// secure pages, so without them it just runs. patience: how long to wait before running anyway, for a
// job that's safe to do twice, in case the other tab was put to sleep in the middle of its own.
export function oneTabAtATime<T>(name: string, job: () => Promise<T>, patience?: number): Promise<T> {
  if (!navigator.locks) return job()
  if (!patience) return navigator.locks.request(name, job) as Promise<T>
  let started = false
  const run = () => {
    started = true
    return job()
  }
  return (navigator.locks.request(name, { signal: AbortSignal.timeout(patience) }, run) as Promise<T>).catch((e) => {
    if (started) throw e
    return job()
  })
}
