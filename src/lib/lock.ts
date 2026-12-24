// Runs a job in one tab at a time: the others wait their turn. Browsers only have locks on
// secure pages, so without them it just runs.
export const oneTabAtATime = <T>(name: string, job: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request(name, job) as Promise<T>) : job()
