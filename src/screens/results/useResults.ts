import { useEffect, useMemo, useRef, useState } from 'react'
import type { SearchResult } from '../../api/discogs/types'
import { toast } from '../../components/Toaster'
import { db } from '../../db/db'
import { useSignedIn } from '../../hooks/session'
import { useAsync } from '../../hooks/useAsync'
import { rememberPage, savedPage } from '../../lib/nav'
import { computeOwnership } from '../../lib/ownership'
import { filterResults, type ResultFilters } from '../../lib/results'
import { searchesOwn } from '../../lib/search'
import { byId, search, searchPage } from './search'
import { kindOf, type Show } from './ShowFilter'

type More = { page: number; results: SearchResult[]; loading: boolean }
type Kept = { show: Show; filters: ResultFilters; more: More }
const FRESH: Kept = { show: 'all', filters: {}, more: { page: 1, results: [], loading: false } }

// how many pages one tap on Show more goes through, looking for more of what's picked
const TRIES = 5

// What a search found, how it's narrowed down, and the pages after the first
export function useResults(qs: string) {
  const { client } = useSignedIn()
  const params = useMemo(() => new URLSearchParams(qs), [qs])
  // coming back to these results (from a release, say) brings back the filters and extra pages
  const [{ show, filters, more }, setView] = useState(() => {
    const saved = savedPage<Kept>()
    return saved ? { ...saved, more: { ...saved.more, loading: false } } : FRESH
  })
  useEffect(() => rememberPage({ show, filters, more } satisfies Kept), [show, filters, more])
  const setMore = (update: (m: More) => More) => setView((v) => ({ ...v, more: update(v.more) }))

  // a new search starts from scratch
  const lastQs = useRef(qs)
  useEffect(() => {
    if (lastQs.current === qs) return
    lastQs.current = qs
    setView(FRESH)
  }, [qs])

  const searched = useAsync(() => search(client, params), [qs, client], `results ${qs}`)
  const { data } = searched
  const loaded = useMemo(() => byId([...(data && 'results' in data ? data.results : []), ...more.results]), [data, more.results])
  const results = useMemo(() => filterResults(loaded, filters), [loaded, filters])

  const pages = data?.kind === 'search' ? data.pages : [1]
  const lastPage = Math.max(...pages)
  async function loadMore() {
    setMore((m) => ({ ...m, loading: true }))
    try {
      const owned = show === 'all' ? [] : await db.collection.toArray()
      const had = new Set(loaded.map((r) => r.id))
      const shows = (r: SearchResult) => show === 'all' || kindOf(computeOwnership(r.id, r.master_id, owned, [])) === show
      // with something picked, keep going until there's more of it, for a few pages at most
      const until = Math.min(more.page + TRIES, lastPage)
      for (let page = more.page + 1; page <= until; page++) {
        const { results } = await searchPage(client, params, page, pages)
        if (lastQs.current !== qs) return // searched for something else meanwhile
        setMore((m) => ({ page, results: [...m.results, ...results], loading: true }))
        if (filterResults(results, filters).some((r) => !had.has(r.id) && shows(r))) break
      }
    } catch (e) {
      if (lastQs.current !== qs) return
      toast((e as Error).message, { tone: 'error' })
    }
    setMore((m) => ({ ...m, loading: false }))
  }

  return {
    params,
    searched,
    loaded,
    results,
    show,
    setShow: (show: Show) => setView((v) => ({ ...v, show })),
    filters,
    setFilters: (filters: ResultFilters) => setView((v) => ({ ...v, filters })),
    // your own are all here from the start
    hasMore: more.page < lastPage && !(show === 'mine' && searchesOwn(params)),
    loadMore,
    loadingMore: more.loading,
  }
}
