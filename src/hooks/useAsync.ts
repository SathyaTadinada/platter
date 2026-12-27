import { useCallback, useEffect, useState, type DependencyList } from 'react'
import { keep, lastKept } from '../db/kept'

export type AsyncState<T> = { loading: boolean; error: Error | null; data: T | undefined }

// Runs fn when deps change; ignores results from stale runs. With a key, data starts as the last answer
// to the same key, while fn runs again.
export function useAsync<T>(fn: () => Promise<T>, deps: DependencyList, key?: string) {
  const [state, setState] = useState<AsyncState<T> & { key?: string }>({ loading: true, error: null, data: undefined })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let live = true
    setState((s) => ({ ...s, loading: true, error: null }))
    fn().then(
      (data) => {
        if (!live) return
        if (key) keep(key, data)
        setState({ loading: false, error: null, data, key })
      },
      (error: Error) => live && setState({ loading: false, error, data: undefined, key }),
    )
    return () => {
      live = false
    }
  }, [...deps, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  const { key: answered, ...rest } = state
  if (key && answered !== key) return { loading: true, error: null, data: lastKept<T>(key), reload }
  return { ...rest, reload }
}
